/* The library: files, links and ready-made messages, with fake storage. */
import { fill, personVars, unknownVars } from "../src/lib/variables";
import assert from "node:assert/strict";
import { tables } from "./fake-db";
import { files, state } from "./fake-storage";
import { deleteItem, libraryItem, listLibrary, prepareUpload, saveItem } from "../src/lib/library";
import { attachmentType, fileProblem, itemProblem, personal, textProblem, type LibraryInput } from "../src/lib/library-items";

process.env.APP_URL = "https://app.test";
const link: LibraryInput = { title: "Map", kind: "link", text: "Hi {first_name}", button_label: "Open it", send_as: "button", url: "https://a.test/x" };

assert.deepEqual(await listLibrary(), [], "no bucket yet = empty");
const a = await saveItem(link);
assert.equal(a.href, `https://app.test/f/${a.id}`);
assert.equal((await listLibrary()).length, 1);

// file: upload, save, replace, delete
const put = async (name: string) => { const u = await prepareUpload(name, 2000); files.set(u.path, { body: "x", type: u.mime, size: 2000 }); return u.path; };
const path = await put("Größe & Plan (v2).PDF");
assert.match(path, /^files\/[0-9a-f-]{36}\/[\w-]+\.pdf$/);
const pdf: LibraryInput = { ...link, title: "Guide", kind: "file", send_as: "file", url: "", text: "", file: { path, name: "Guide.pdf" } };
const b = await saveItem(pdf);
assert.equal(b.file!.size, 2000); assert.equal(attachmentType(b.file), "file");
const path2 = await put("new.pdf");
await saveItem({ ...pdf, id: b.id, file: { path: path2, name: "new.pdf" } });
assert.ok(!files.has(path) && files.has(path2), "the replaced file is removed");
await assert.rejects(saveItem({ ...pdf, file: { path: `files/${b.id}/never.pdf`, name: "never.pdf" } }), /didn't arrive/);
await assert.rejects(saveItem({ ...pdf, file: { path: "index/1.json", name: "x.pdf" } }), /Choose the file again/);
const zip = await put("a.zip");
await assert.rejects(saveItem({ ...pdf, file: { path: zip, name: "a.zip" } }), /Send it as a button/);

// in use: can't be deleted or turned into a plain message
tables.automations = [{ id: "x", name: "Free guide", resource_url: b.href, steps: [] }];
assert.match((await deleteItem(b.id))!, /Free guide/);
await assert.rejects(saveItem({ ...link, kind: "text", id: b.id }), /Free guide/);
tables.automations = [];
assert.equal(await deleteItem(b.id), null);
assert.ok(!files.has(path2)); assert.equal(await libraryItem(b.id), null);

// a read error must never empty the library
state.broken = true;
await assert.rejects(listLibrary()); await assert.rejects(saveItem(link));
state.broken = false;
assert.equal((await listLibrary()).length, 1);
for (let i = 0; i < 9; i++) await saveItem({ ...link, title: `L${i}` });
assert.equal((await listLibrary()).length, 10);
assert.equal([...files.keys()].filter((k) => k.startsWith("index/")).length, 5, "keeps the last 5 lists");

// rules
assert.ok(fileProblem("x.html", 10) && fileProblem("x.svg", 10) && fileProblem("x.pdf", 26 * 1024 * 1024) && !fileProblem("x.PDF", 10));
assert.equal(attachmentType({ mime: "image/png", size: 9 * 1024 * 1024 }), null);
assert.ok(itemProblem({ ...link, url: "javascript:alert(1)" }) && itemProblem({ ...link, title: " " }) && !itemProblem(link));
assert.ok(textProblem(link, "x".repeat(641)) && !textProblem(link, "x".repeat(640)));
assert.equal(personal("Hi {first_name} {username}", { name: "Anna B", username: "anna" }), "Hi Anna @anna");
assert.equal(personal("{First_name} {LAST_NAME} {x}", { name: "Anna  van Berg" }), "Anna van Berg {x}", "capitals don't matter, unknown text stays");

// variables in automations
const jo = personVars({ name: "John Doe", username: "john.doe" });
assert.equal(fill("Dear {First_name} {last_name}, {name} {username}{typo}", jo), "Dear John Doe, John Doe @john.doe");
assert.equal(fill("{first_name}|{last_name}|{name}", personVars({ username: "fan" })), "fan||fan", "right after a comment only the username is known");
assert.deepEqual(unknownVars("{first_name} {Email} {firstname} {first name} {firstname}"), ["{firstname}", "{first name}"]);
console.log("✅ all library assertions passed");
