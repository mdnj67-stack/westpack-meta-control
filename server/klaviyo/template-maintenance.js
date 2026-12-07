// Housekeeping on one Klaviyo template, asked for by id AND by its current name:
//   deleteTemplate            - removes a stray template (e.g. a push that went wrong)
//   updateTemplateDefinition  - puts a new definition into an existing drag-and-drop template, in place
// Both refuse unless the template's name in Klaviyo is exactly the name the caller expects, so an id typed or copied wrong
// can never delete or overwrite somebody's email. Neither touches a campaign: a campaign message holds its own copy of
// the template it was given, so deleting or changing a template never changes what a campaign will send.
// Added 2026-12-07 (W50): the app could create templates but not remove the one it had made wrongly, and the
// proofreader's drag-and-drop template could only be cloned, not brought up to date.
const { sanitizeDefinitionForUpdate } = require("../lib/klaviyo-template-create");

const API = "https://a.klaviyo.com/api";

function refusal(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function readTemplate(klaviyoRequest, headers, templateId) {
  const id = String(templateId || "").trim();
  if (!/^[A-Za-z0-9]{4,12}$/.test(id)) throw refusal("A template id is required.", "bad_request");
  const payload = await klaviyoRequest(`${API}/templates/${encodeURIComponent(id)}?additional-fields[template]=definition`, headers);
  const attributes = payload?.data?.attributes || {};
  return {
    id: String(payload?.data?.id || id),
    name: String(attributes.name || ""),
    editorType: String(attributes.editor_type || ""),
    updated: String(attributes.updated || ""),
    definition: attributes.definition || null
  };
}

function assertExpectedName(template, expectName) {
  const expected = String(expectName || "");
  if (!expected.trim()) throw refusal("expectName is required: the template's exact current name.", "bad_request");
  if (template.name !== expected) {
    throw refusal(`Template ${template.id} is named "${template.name}", not "${expected}". Nothing was changed.`, "name_mismatch");
  }
}

async function deleteTemplate({ klaviyoRequest, headers, templateId, expectName, dryRun = false }) {
  const template = await readTemplate(klaviyoRequest, headers, templateId);
  assertExpectedName(template, expectName);
  const summary = { templateId: template.id, name: template.name, editorType: template.editorType, updated: template.updated };
  if (dryRun) return { ...summary, dryRun: true, deleted: false };
  await klaviyoRequest(`${API}/templates/${encodeURIComponent(template.id)}`, headers, "DELETE");
  return { ...summary, deleted: true };
}

async function updateTemplateDefinition({ klaviyoRequest, headers, templateId, expectName, definition, dryRun = false }) {
  if (!definition || typeof definition !== "object" || !definition.body) {
    throw refusal("A drag-and-drop definition with a body is required.", "bad_request");
  }
  const template = await readTemplate(klaviyoRequest, headers, templateId);
  assertExpectedName(template, expectName);
  if (template.editorType !== "SYSTEM_DRAGGABLE") {
    throw refusal(`Template ${template.id} is ${template.editorType || "not drag-and-drop"}; only a drag-and-drop template takes a definition.`, "wrong_editor");
  }
  const summary = { templateId: template.id, name: template.name, editorType: template.editorType, previousUpdated: template.updated };
  if (dryRun) return { ...summary, dryRun: true, updated: false };
  await klaviyoRequest(`${API}/templates/${encodeURIComponent(template.id)}?additional-fields[template]=definition`, headers, "PATCH", {
    data: { type: "template", id: template.id, attributes: { definition: sanitizeDefinitionForUpdate(definition) } }
  });
  return { ...summary, updated: true };
}

module.exports = { readTemplate, assertExpectedName, deleteTemplate, updateTemplateDefinition };
