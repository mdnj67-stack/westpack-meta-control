const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { deleteTemplate, updateTemplateDefinition } = require("../server/klaviyo/template-maintenance");

function fakeKlaviyo(template) {
  const calls = [];
  const klaviyoRequest = async (url, headers, method = "GET", body) => {
    calls.push({ url, method, body });
    if (method === "GET") return { data: { id: template.id, attributes: { name: template.name, editor_type: template.editorType, updated: "2026-12-07T08:10:00+00:00", definition: { body: { sections: [] } } } } };
    return null;
  };
  return { klaviyoRequest, calls };
}

test("a template is deleted only when its current name is exactly the expected one", async () => {
  const { klaviyoRequest, calls } = fakeKlaviyo({ id: "WWHKgm", name: "W50: Smykkeæske feature (sortiment) | Dansk (DK) | DK | Draft | 2026-12-07 08:10", editorType: "CODE" });
  await assert.rejects(
    deleteTemplate({ klaviyoRequest, headers: {}, templateId: "WWHKgm", expectName: "W50: Smykkeæske feature (sortiment)" }),
    (error) => error.code === "name_mismatch"
  );
  await assert.rejects(deleteTemplate({ klaviyoRequest, headers: {}, templateId: "WWHKgm", expectName: "" }), (error) => error.code === "bad_request");
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);

  const dry = await deleteTemplate({ klaviyoRequest, headers: {}, templateId: "WWHKgm", expectName: "W50: Smykkeæske feature (sortiment) | Dansk (DK) | DK | Draft | 2026-12-07 08:10", dryRun: true });
  assert.equal(dry.deleted, false);
  assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);

  const done = await deleteTemplate({ klaviyoRequest, headers: {}, templateId: "WWHKgm", expectName: "W50: Smykkeæske feature (sortiment) | Dansk (DK) | DK | Draft | 2026-12-07 08:10" });
  assert.equal(done.deleted, true);
  const deletes = calls.filter((c) => c.method === "DELETE");
  assert.equal(deletes.length, 1);
  assert.match(deletes[0].url, /\/api\/templates\/WWHKgm$/);
});

test("a definition goes only into a drag-and-drop template of the expected name, without its block ids", async () => {
  const definition = { body: { sections: [{ id: 1, rows: [{ columns: [{ blocks: [{ id: 9, type: "html", data: { content: "<p>v8</p>" } }] }] }] }] } };
  const code = fakeKlaviyo({ id: "WtEddP", name: "W50 UK", editorType: "CODE" });
  await assert.rejects(updateTemplateDefinition({ klaviyoRequest: code.klaviyoRequest, headers: {}, templateId: "WtEddP", expectName: "W50 UK", definition }), (error) => error.code === "wrong_editor");
  assert.equal(code.calls.filter((c) => c.method === "PATCH").length, 0);

  const dnd = fakeKlaviyo({ id: "UGQuYf", name: "W50: Smykkeæske feature (sortiment)", editorType: "SYSTEM_DRAGGABLE" });
  await assert.rejects(updateTemplateDefinition({ klaviyoRequest: dnd.klaviyoRequest, headers: {}, templateId: "UGQuYf", expectName: "W50", definition }), (error) => error.code === "name_mismatch");
  await assert.rejects(updateTemplateDefinition({ klaviyoRequest: dnd.klaviyoRequest, headers: {}, templateId: "UGQuYf", expectName: "W50: Smykkeæske feature (sortiment)", definition: {} }), (error) => error.code === "bad_request");
  const done = await updateTemplateDefinition({ klaviyoRequest: dnd.klaviyoRequest, headers: {}, templateId: "UGQuYf", expectName: "W50: Smykkeæske feature (sortiment)", definition });
  assert.equal(done.updated, true);
  const patch = dnd.calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.data.id, "UGQuYf");
  const block = patch.body.data.attributes.definition.body.sections[0].rows[0].columns[0].blocks[0];
  assert.equal(block.data.content, "<p>v8</p>");
  assert.equal(block.id, undefined);
  assert.equal(patch.body.data.attributes.name, undefined, "the name is left alone");
});

test("the rollout route offers both modes and records a delete in the audit log", () => {
  const route = fs.readFileSync(path.join(__dirname, "..", "api", "klaviyo", "push-template-rollout.js"), "utf8");
  assert.match(route, /mode === "template_delete" \|\| mode === "template_update_definition"/);
  assert.match(route, /klaviyo_template_deleted/);
  const audit = fs.readFileSync(path.join(__dirname, "..", "server", "campaign", "audit-log.js"), "utf8");
  assert.match(audit, /"klaviyo_template_deleted"/);
});
