// Isolated editor regression tests. No network, external database or object store.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const ts = require("typescript");

function load(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const result = {};
  new Function("exports", "require", "fetch", outputText)(result, name => {
    assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
    return dependencies[name];
  }, () => { throw Error("Unexpected network request"); });
  return result;
}

async function checkSchema() {
  const db = new PGlite();
  try {
    const sql = readFileSync("prisma/portfolio-items.sql", "utf8");
    // Existing installation with a client already on the public homepage.
    await db.exec(`
      CREATE TABLE "PortfolioItem" (
        id TEXT PRIMARY KEY, kind VARCHAR(7) NOT NULL, title VARCHAR(120) NOT NULL,
        url VARCHAR(2048), "imageUrl" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO "PortfolioItem" (id,kind,title,"imageUrl") VALUES ('old','client','Existing','/logo.png');
    `);
    await db.exec(sql);
    const read = () => db.query('SELECT title, revision, "removedAt" IS NOT NULL AS hidden FROM "PortfolioItem" ORDER BY id');
    assert.deepEqual((await read()).rows, [{ title: "Existing", revision: 0, hidden: false }]);
    await db.exec(`UPDATE "PortfolioItem" SET revision = 2, "removedAt" = CURRENT_TIMESTAMP WHERE id = 'old'`);
    await db.exec(sql);
    assert.deepEqual((await read()).rows, [{ title: "Existing", revision: 2, hidden: true }], "A second deploy must keep edits and removals");
    await assert.rejects(db.exec('UPDATE "PortfolioItem" SET revision = NULL'), /not-null/);
    await db.exec("CREATE SCHEMA fresh; SET search_path = fresh");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`INSERT INTO "PortfolioItem" (id,kind,title,url,"imageUrl") VALUES ('new','project','Fresh','https://example.test/','/a.webp')`);
    assert.deepEqual((await read()).rows, [{ title: "Fresh", revision: 0, hidden: false }]);
    const columns = await db.query(`SELECT column_name, data_type, is_nullable, datetime_precision
      FROM information_schema.columns WHERE table_schema='fresh' AND table_name='PortfolioItem'
      AND column_name IN ('revision','removedAt') ORDER BY column_name`);
    assert.deepEqual(columns.rows, [
      { column_name: "removedAt", data_type: "timestamp without time zone", is_nullable: "YES", datetime_precision: 3 },
      { column_name: "revision", data_type: "integer", is_nullable: "NO", datetime_precision: null },
    ]);
  } finally { await db.close(); }
}

const data = load("lib/data.ts");
const staticProject = data.webProjects[0];
const staticClient = data.clients[0];
const dynamicProject = {
  id: "portfolio-2e5e32c6-3b27-4bdf-b173-301ab4c571da", kind: "project", title: "Dynamic example",
  imageUrl: "https://example.test/cover.webp", url: "https://example.test/", revision: 0, removedAt: null,
};
const dynamicClient = {
  id: "portfolio-3c192d59-f9df-4edd-86d5-51ae01d1a063", kind: "client", title: "Brand example",
  imageUrl: "https://example.test/logo.webp", url: null, revision: 0, removedAt: null,
};
let items = new Map([dynamicProject, dynamicClient].map(item => [item.id, { ...item }]));
let descriptions = new Map();
let user = { userId: "admin" }, concurrentUpdate = false;
const uploads = [], deleted = [], invalidations = [];
const prisma = {
  portfolioItem: {
    async findMany({ select } = {}) {
      return [...items.values()].map(row => select
        ? Object.fromEntries(Object.entries(row).filter(([field]) => select[field]))
        : structuredClone(row));
    },
    async create({ data }) {
      assert.ok(!items.has(data.id), "Duplicate id");
      const row = { removedAt: null, revision: 0, ...data };
      items.set(data.id, row);
      return row;
    },
    async updateMany({ where, data }) {
      const row = items.get(where.id);
      if (!row || row.kind !== where.kind || row.revision !== where.revision || concurrentUpdate) return { count: 0 };
      if (where.removedAt === null ? row.removedAt !== null : where.removedAt?.not !== null || !row.removedAt) return { count: 0 };
      for (const [field, value] of Object.entries(data)) {
        if (value !== undefined) row[field] = value?.increment ? row[field] + value.increment : value;
      }
      return { count: 1 };
    },
  },
  webProjectDescription: {
    async findMany() { return [...descriptions].map(([projectId, description]) => ({ projectId, description })); },
    async upsert({ where, create, update }) {
      descriptions.set(where.projectId, (descriptions.has(where.projectId) ? update : create).description);
    },
  },
  async $transaction(callback) {
    const backup = structuredClone([items, descriptions]);
    try { return await callback(prisma); }
    catch (error) { [items, descriptions] = backup; throw error; }
  },
};

const dependencies = {
  "node:crypto": require("node:crypto"), "next/server": require("next/server"), "@prisma/client": require("@prisma/client"),
  sharp: require("sharp"),
  "next/cache": {
    unstable_cache: fn => fn,
    revalidateTag: tag => invalidations.push(tag),
    revalidatePath: path => invalidations.push(path),
  },
  "@vercel/blob": {
    put: async (name, buffer, options) => {
      const url = "https://test.public.blob.vercel-storage.com/" + name;
      uploads.push({ url, buffer, options });
      return { url };
    },
    del: async url => { deleted.push(url); },
  },
  "@/lib/data": data, "@/lib/prisma": { prisma },
  "@/lib/session": { getCurrentUser: async () => user, isSuperAdmin: async id => id === "admin" },
  "@/lib/portfolio-item-fields": load("lib/portfolio-item-fields.ts"),
  "@/lib/portfolio-description-fields": load("lib/portfolio-description-fields.ts"),
};
const catalog = load("lib/portfolio-catalog.ts", dependencies);
const descriptionsLib = load("lib/portfolio-descriptions.ts", dependencies);
const route = load("app/api/portfolio/items/route.ts", {
  ...dependencies, "@/lib/portfolio-catalog": catalog, "@/lib/portfolio-descriptions": descriptionsLib,
});

async function request(method, fields, status, origin = "https://example.test") {
  const form = new FormData();
  for (const [field, value] of Object.entries(fields)) if (value !== undefined) form.set(field, value);
  const before = structuredClone([items, descriptions]);
  const response = await route[method](new Request("https://example.test/api/portfolio/items", {
    method, headers: origin ? { "X-Portfolio-Request": "1", origin } : {}, body: form,
  }));
  const body = await response.json();
  const label = `${method} ${fields.id ?? fields.kind} expected ${status}, got ${response.status} ${JSON.stringify(body)}`;
  if (status === "4xx") assert.ok(response.status >= 400 && response.status < 500, label);
  else assert.equal(response.status, status, label);
  if (!response.ok) {
    assert.ok(typeof body.error === "string" && body.error, label);
    assert.deepEqual([items, descriptions], before, "A rejected mutation must not change any portfolio record");
  } else {
    if (method === "POST") assert.ok(body.id);
    else assert.equal(body.id, fields.id);
    assert.equal(body.revision, method === "POST" ? 0 : Number(fields.revision) + 1);
  }
  return body;
}

async function checkEditor() {
  const initial = await catalog.readPortfolioEditorCatalog();
  const originals = structuredClone({ webProjects: data.webProjects, clients: data.clients });
  assert.equal(initial.projects.length, data.webProjects.length + 1);
  assert.equal(initial.clients.length, data.clients.length + 1);
  assert.deepEqual(initial.removedProjects, []);
  const all = [...initial.projects, ...initial.clients];
  assert.ok(all.every(item => item.id && item.revision === 0));
  assert.equal(new Set(all.map(item => item.id)).size, all.length, "Static and stored entries need distinct stable ids");

  // A transient read failure must never resurface a removed static project.
  const { DATABASE_URL } = process.env;
  const { findMany } = prisma.portfolioItem;
  const log = console.error;
  try {
    process.env.DATABASE_URL = "postgres://isolated.invalid/example";
    prisma.portfolioItem.findMany = async () => { throw Error("offline"); };
    console.error = () => {};
    assert.deepEqual(await catalog.getPublicPortfolioCatalog(), { projects: [], clients: [] });
  } finally {
    prisma.portfolioItem.findMany = findMany;
    console.error = log;
    if (DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = DATABASE_URL;
  }

  const project = { kind: "project", id: staticProject.id, revision: 0 };
  const edit = { ...project, title: "Test redesign", description: "Testing a change" };
  for (const method of ["PATCH", "DELETE"]) {
    const fields = method === "PATCH" ? edit : project;
    await request(method, fields, 403, false);
    await request(method, fields, 403, "https://unrelated.test");
    user = null;
    await request(method, fields, 401);
    user = { userId: "editor" };
    await request(method, fields, 403);
    user = { userId: "admin" };
    await request(method, { ...fields, kind: "client" }, "4xx");
    await request(method, { ...fields, id: "absent-item" }, "4xx");
    await request(method, { ...fields, revision: undefined }, "4xx");
    await request(method, { ...fields, revision: 4 }, 409);
  }
  for (const invalid of [
    { title: "   " }, { title: "a".repeat(121) }, { title: "A\nB" }, { description: "a".repeat(1201) },
    { revision: -1 }, { revision: "0.5" }, { revision: "bad" }, { revision: "2147483647" }, { kind: "other" },
    { url: "javascript:alert(1)" }, { url: "https://user@example.test/" },
    { image: new File(["bad data"], "bad.png", { type: "image/png" }) },
  ]) await request("PATCH", { ...edit, ...invalid }, "4xx");
  await request("PATCH", { ...edit, title: dynamicProject.title.toUpperCase() }, 409);
  await request("PATCH", { ...edit, url: data.webProjects[1].url }, 409);
  assert.equal(uploads.length, 0);

  for (const { id, title } of [staticProject, dynamicProject]) {
    const target = { kind: "project", id, revision: 0 };
    await request("DELETE", target, 200);
    const hidden = await catalog.readPortfolioEditorCatalog();
    assert.equal(hidden.projects.some(item => item.id === id), false);
    assert.deepEqual(hidden.removedProjects.map(item => [item.id, item.revision, item.title]), [[id, 1, title]]);
    assert.equal((await catalog.readPortfolioCatalog()).projects.some(item => item.id === id), false);
    assert.ok(items.get(id).removedAt instanceof Date);
    await request("POST", { kind: "project", title, url: "https://unused.test/" }, 409);
    await request("PATCH", { ...target, restore: "true" }, 409);
    await request("PATCH", { ...target, revision: 1, restore: "true" }, 200);
    const restored = await catalog.readPortfolioEditorCatalog();
    assert.equal(restored.projects.find(item => item.id === id)?.revision, 2);
    assert.deepEqual(restored.removedProjects, []);
    assert.deepEqual((await catalog.readPortfolioCatalog()).projects.filter(item => item.id === id).map(item => item.title), [title]);
    await request("DELETE", target, 409);
  }

  await request("PATCH", { ...edit, revision: 2 }, 200);
  assert.equal((await descriptionsLib.readProjectDescriptions())[project.id], edit.description);
  assert.equal((await catalog.readPortfolioCatalog()).projects.find(item => item.id === project.id)?.title, edit.title);
  await request("PATCH", { ...edit, title: "Outdated", revision: 2 }, 409);
  await request("PATCH", { ...edit, revision: 3, description: "" }, 200);
  assert.ok(!(await descriptionsLib.readProjectDescriptions())[project.id]);

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const image = new File([png], "logo.png", { type: "image/png" });
  // The earlier catalog read succeeded, but another editor won just before commit.
  concurrentUpdate = true;
  await request("PATCH", { ...edit, revision: 4, image }, 409);
  concurrentUpdate = false;
  assert.equal(uploads.length, 1);
  assert.deepEqual(deleted, [uploads[0].url], "Only the rejected replacement should be discarded");
  for (const { id } of [staticClient, dynamicClient, ...data.clients.filter(client => client.url === "#")]) {
    const title = "Brand " + id;
    await request("PATCH", { id, kind: "client", revision: 0, title, image }, 200);
    const last = uploads.at(-1);
    assert.equal(last.options.contentType, "image/webp");
    assert.equal((await dependencies.sharp(last.buffer).metadata()).format, "webp");
    const visible = await catalog.readPortfolioCatalog();
    assert.equal(visible.clients.length, initial.clients.length, "Editing a client should not duplicate it");
    assert.equal(visible.clients.find(client => client.name === title)?.logo, last.url);
    await request("PATCH", { id, kind: "client", revision: 1, title: title + " updated" }, 200);
    const current = (await catalog.readPortfolioEditorCatalog()).clients.find(client => client.id === id);
    assert.equal(current.logo, last.url, "Renaming a client retains its logo");
    assert.equal(current.revision, 2);
  }
  const added = await request("POST", { kind: "client", title: "Test new client", image }, 201);
  assert.equal((await catalog.readPortfolioEditorCatalog()).clients.find(client => client.id === added.id)?.revision, 0);
  await request("PATCH", { kind: "client", id: added.id, revision: 0, title: "Renamed new client" }, 200);
  assert.equal((await catalog.readPortfolioCatalog()).clients.filter(client => client.name === "Renamed new client").length, 1);
  assert.deepEqual(deleted, [uploads[0].url], "A successful update should never delete another asset");
  assert.deepEqual({ webProjects: data.webProjects, clients: data.clients }, originals, "Edits never mutate static fixtures");
  assert.ok(invalidations.includes(catalog.PORTFOLIO_CATALOG_TAG));
  assert.ok(invalidations.includes(descriptionsLib.PROJECT_DESCRIPTIONS_TAG));
  assert.ok(invalidations.includes("/") && invalidations.includes("/portofoliu"));
}

(async () => {
  await checkSchema();
  await checkEditor();
  console.log("Portfolio editor passed: additive SQL, superadmin permissions, validation, version conflicts, reversible removals, static overrides, descriptions and logo replacement.");
})().catch(error => { console.error(error); process.exitCode = 1; });
