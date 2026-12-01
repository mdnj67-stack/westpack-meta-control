const { getConfig } = require("../../server/lib/config");
const { requireAuth } = require("../../server/lib/auth");
const { readJsonBody, readRawBody, sendJson } = require("../../server/lib/http");
const {
  addAsanaTaskComment,
  attachFileToAsanaTask,
  buildAsanaProject,
  createAsanaContentRequest,
  createAsanaTask,
  createAsanaTaskFromTemplate,
  findAsanaUsers,
  getAsanaConnectionProfile,
  getAsanaProjectTasks,
  getAsanaTaskBundle,
  getAsanaTaskComments,
  getAsanaTaskTemplates,
  getAsanaWorkspaceProjects,
  moveAsanaTaskToProject,
  readAsanaProject,
  resolveAsanaProjectGid,
  sortAsanaSectionByDueDate,
  updateAsanaTask
} = require("../../server/lib/asana");
const { assembleCampaignObject } = require("../../server/campaign/object");
const {
  buildCampaignEnvironmentSeries,
  buildCampaignCarouselSuggestionSchema,
  buildCampaignCarouselSuggestionsPrompt,
  buildCampaignArtifactsPrompt,
  buildCampaignArtifactSchema,
  buildCampaignBrainPrompt,
  buildCampaignBrainSchema,
  compileCampaignEmailDraft,
  extractJsonText,
  normalizeCampaignArtifactResult,
  normalizeCampaignBrainInput,
  normalizeCampaignBrainResult,
  selectReachableCampaignEmailImages
} = require("../../server/campaign/brain");
const {
  buildMetaFromMasterPrompt,
  buildMetaFromMasterSchema,
  normalizeMetaFromMasterResult,
  extractMasterVisualUrls
} = require("../../server/campaign/meta-from-master");
const historicalStore = require("../../server/meta/historical-store");
const { readHistoricalIntelligence } = historicalStore;
const commentApproval = require("../../server/agents/comment-approval");
const { buildMetaIntelligencePromptBlock } = require("../../server/meta/historical-intelligence");
const {
  buildMetaCreativeReviewPrompt,
  buildMetaCreativeReviewSchema,
  normalizeMetaCreativeReview
} = require("../../server/campaign/meta-quality-director");
const { getCampaignLearningStatus, moderateArtifactLearning, recordArtifactLearning } = require("../../server/campaign/campaign-learning-service");
const {
  assertSafeCampaignAssetUrl,
  uploadEmailVisualFileToKlaviyo,
  uploadEmailVisualToKlaviyo
} = require("../../server/campaign/email-asset-hosting");
const {
  deleteStudioDraft,
  getStudioDraftStoreProfile,
  readStudioDraft,
  writeStudioDraft
} = require("../../server/campaign/studio-draft-store");
const { getAuditLogProfile, listAuditEvents, recordAuditEvent } = require("../../server/campaign/audit-log");
const {
  deleteAssetRecord,
  getAssetLibraryStoreProfile,
  readAssetLibrary,
  saveAssetRecord
} = require("../../server/campaign/asset-library-store");

const CAMPAIGN_ASSET_MAX_REDIRECTS = 5;

// Node's fetch dereferences a "follow" redirect chain itself with no per-hop hook, so an
// attacker-controlled host could 3xx to a private/loopback/metadata address before any of our
// checks run again. Walk the chain ourselves with redirect: "manual" so every hop's target is
// validated by assertSafeCampaignAssetUrl before it is ever requested.
async function fetchCampaignAssetSafely(sourceUrl, { timeoutMs }) {
  let currentUrl = assertSafeCampaignAssetUrl(sourceUrl);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; ; hop += 1) {
    const response = await fetch(currentUrl, { redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      if (hop >= CAMPAIGN_ASSET_MAX_REDIRECTS) {
        throw new Error("Campaign asset redirected too many times.");
      }
      const location = response.headers.get("location");
      if (!location) throw new Error("Campaign asset redirect is missing a Location header.");
      currentUrl = assertSafeCampaignAssetUrl(new URL(location, currentUrl).toString());
      continue;
    }
    return { response, finalUrl: currentUrl };
  }
}

async function proxyCampaignAsset(req, res) {
  const sourceUrl = assertSafeCampaignAssetUrl(req.query?.url || "");
  const { response, finalUrl } = await fetchCampaignAssetSafely(sourceUrl, { timeoutMs: 25_000 });
  if (!response.ok) throw new Error(`Campaign asset download failed (${response.status}).`);
  assertSafeCampaignAssetUrl(response.url || finalUrl);
  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("image/")) throw new Error("Campaign asset did not return an image.");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  const maxStreamBytes = 20_000_000;
  if (declaredSize > maxStreamBytes) throw new Error("Campaign asset is too large to render.");
  if (!response.body) throw new Error("Campaign asset returned no image body.");
  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "private, max-age=300");
  let streamedBytes = 0;
  for await (const chunk of response.body) {
    streamedBytes += chunk.byteLength;
    if (streamedBytes > maxStreamBytes) {
      res.destroy(new Error("Campaign asset is too large to render."));
      return;
    }
    res.write(Buffer.from(chunk));
  }
  if (!streamedBytes) throw new Error("Campaign asset is empty.");
  res.end();
}

async function downloadCampaignAssetFile(sourceUrl) {
  const safeSourceUrl = assertSafeCampaignAssetUrl(sourceUrl);
  const { response, finalUrl } = await fetchCampaignAssetSafely(safeSourceUrl, { timeoutMs: 20_000 });
  if (!response.ok) throw new Error(`Campaign asset download failed (${response.status}).`);
  assertSafeCampaignAssetUrl(response.url || finalUrl);
  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!contentType.startsWith("image/")) throw new Error("Campaign asset did not return an image.");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 5_000_000) throw new Error("Campaign asset is too large to add to Klaviyo.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 5_000_000) throw new Error("Campaign asset is empty or too large to add to Klaviyo.");
  return { bytes, contentType };
}

function decodeCampaignImageDataUri(dataUri = "") {
  // GIF is allowed so an animation built for an email can be hosted like any other image; the
  // uploader (email-asset-hosting.js) already names and types .gif files.
  const match = String(dataUri || "").match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([a-z0-9+/=]+)$/i);
  if (!match) throw new Error("Cropped campaign image is not a supported image payload.");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 5_000_000) throw new Error("Cropped campaign image is empty or too large.");
  return { bytes, contentType: match[1].toLowerCase() };
}

function buildEmailVisualPrompts(input, plan, emailArtifact) {
  const campaignAngle = String(plan?.campaign?.coreAngle || input.objective || input.title || "premium Westpack campaign");
  const shared = [
    `Campaign: ${campaignAngle}.`,
    "Create a premium Scandinavian editorial email visual using only the supplied Westpack product photography as product truth.",
    "Preserve exact product identity, silhouette, proportions, logo embossing, seams, closures, colours, materials and jewellery placement.",
    "You may crop, reframe, extend backgrounds, balance lighting, remove dead space and combine supplied photographs into one coherent composition.",
    "Do not invent products, alter logos, add text, add watermarks, distort jewellery, or make the result look synthetic.",
    `Art direction: ${emailArtifact?.visualDirection || "soft luxury"}; warm Nordic restraint, tactile materials, quiet confidence, commercial clarity.`
  ].join(" ");
  return [
    {
      role: "hero",
      name: "email-hero-editorial.jpg",
      prompt: `${shared} Produce a wide campaign hero with one decisive focal product arrangement, elegant negative space and a refined editorial crop. It must feel like the opening spread of a luxury commerce email, not a raw square packshot.`
    },
    {
      role: "diptych",
      name: "email-diptych-story.jpg",
      prompt: `${shared} Produce one wide image designed as a sophisticated two-panel diptych. Combine two complementary supplied product views with consistent scale, colour treatment and a clean central gutter. Use contrasting wide and detail perspectives.`
    },
    {
      role: "detail",
      name: "email-detail-banner.jpg",
      prompt: `${shared} Produce a wide detail-led story banner. Use a close crop and a supporting product view to emphasize tactile finish, presentation quality and retail desirability while keeping the composition calm and premium.`
    }
  ];
}

module.exports = async (req, res) => {
  const config = getConfig();
  const requestedAction = String(req.query?.action || "").trim().toLowerCase();
  if (!requireAuth(req, res, config)) {
    return;
  }

  if (req.method === "GET") {
    const action = requestedAction;
    if (!new Set(["asana_status", "asana_projects", "asana_tasks", "asana_task", "asana_task_templates", "asana_users", "asana_project_read", "asset_proxy", "campaign_learning_status", "studio_draft_load", "audit_log", "asset_library_load"]).has(action)) {
      sendJson(res, 400, { error: "Unsupported Campaign Brain GET action." });
      return;
    }
    if (action === "asset_library_load") {
      sendJson(res, 200, {
        ok: true,
        records: await readAssetLibrary(req.query?.campaignKey || ""),
        store: getAssetLibraryStoreProfile()
      });
      return;
    }
    if (action === "audit_log") {
      sendJson(res, 200, {
        ok: true,
        entries: await listAuditEvents({ limit: req.query?.limit, campaignKey: req.query?.campaignKey || "" }),
        store: getAuditLogProfile()
      });
      return;
    }
    if (action === "studio_draft_load") {
      sendJson(res, 200, {
        ok: true,
        draft: await readStudioDraft(req.query?.campaignKey || ""),
        store: getStudioDraftStoreProfile()
      });
      return;
    }
    if (action === "campaign_learning_status") {
      sendJson(res, 200, { ok: true, ...(await getCampaignLearningStatus()) });
      return;
    }
    if (action === "asset_proxy") {
      try {
        await proxyCampaignAsset(req, res);
      } catch (error) {
        sendJson(res, 502, { error: error.message || "Could not proxy campaign asset." });
      }
      return;
    }
    if (!config.asanaAccessToken) {
      sendJson(res, 503, {
        ok: false,
        configured: false,
        error: "ASANA_ACCESS_TOKEN is not configured."
      });
      return;
    }
    try {
      if (action === "asana_tasks") {
        const { kind: projectKind, projectGid } = resolveAsanaProjectGid(config, req.query?.kind);
        if (!projectGid) {
          sendJson(res, 503, { error: `Asana ${projectKind} project is not configured.` });
          return;
        }
        const tasks = await getAsanaProjectTasks(config, projectGid, {
          includeCompleted: String(req.query?.includeCompleted || "") === "true"
        });
        sendJson(res, 200, {
          ok: true,
          readOnly: true,
          kind: projectKind,
          projectGid: String(projectGid).trim(),
          tasks
        });
        return;
      }
      if (action === "asana_task") {
        const withComments = String(req.query?.comments || "") === "true";
        const [bundle, comments] = await Promise.all([
          getAsanaTaskBundle(config, req.query?.taskGid),
          withComments ? getAsanaTaskComments(config, req.query?.taskGid) : null
        ]);
        sendJson(res, 200, {
          ok: true,
          readOnly: true,
          ...bundle,
          ...(withComments ? { comments } : {})
        });
        return;
      }
      // A whole project the token owner owns, column by column with every card's notes - see readAsanaProject.
      if (action === "asana_project_read") {
        sendJson(res, 200, { ok: true, readOnly: true, ...(await readAsanaProject(config, req.query?.projectGid)) });
        return;
      }
      if (action === "asana_task_templates") {
        const templates = await getAsanaTaskTemplates(config, req.query?.kind || "campaign");
        sendJson(res, 200, { ok: true, readOnly: true, kind: String(req.query?.kind || "campaign"), templates });
        return;
      }
      if (action === "asana_users") {
        sendJson(res, 200, { ok: true, readOnly: true, users: await findAsanaUsers(config, req.query?.query) });
        return;
      }
      const profile = await getAsanaConnectionProfile(config);
      if (action === "asana_projects") {
        const workspaceGid = String(req.query?.workspaceGid || profile.workspaces?.[0]?.gid || "");
        const projects = await getAsanaWorkspaceProjects(config, workspaceGid);
        sendJson(res, 200, {
          ok: true,
          readOnly: true,
          workspaceGid,
          projects
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        configured: true,
        readOnly: true,
        profile,
        projects: {
          campaignConfigured: Boolean(config.asanaCampaignProjectGid),
          contentConfigured: Boolean(config.asanaContentProjectGid)
        }
      });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, {
        ok: false,
        configured: true,
        error: error?.message || "Could not connect to Asana."
      });
    }
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    sendJson(res, 405, { error: "Method not allowed." });
    return;
  }

  // Feedback on a creative or content task, e.g. why a design was not used in an ad. Named in the query so
  // it is dispatched before the OpenAI check below, which it does not need.
  //
  // On someone else's task the user approves first (server/agents/comment-approval.js). In a chat that is
  // `approvedByUser: true`, sent only after the user approved this exact text there. From an agent run that flag does
  // not count: the comment is kept as a proposal the user sends or drops in the Kontrolrum (202, posted: false).
  const agentRun = commentApproval.agentRunOf(req);
  if (requestedAction === "asana_comment") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    let input = null;
    try {
      input = await readJsonBody(req);
      const approved = !agentRun && input?.approvedByUser === true;
      // An agent's comment on the user's own task starts with 🤖 like all its others, so the Asana inbox never reads it as
      // the user - an agent writing "send" there must not approve its own proposal.
      const raw = String(input?.text || "").trim();
      const text = agentRun && raw && !raw.startsWith("🤖") ? `🤖 ${raw}` : raw;
      sendJson(res, 200, { ok: true, comment: await addAsanaTaskComment(config, input?.taskGid, text, { approved }) });
    } catch (error) {
      if (error?.code === "needs_approval" && agentRun) {
        try {
          const run = agentRun === "agent" ? null : await historicalStore.readAgentDoc(`agents/runs/${agentRun}.json`).catch(() => null);
          const stored = await commentApproval.readProposals(historicalStore);
          const out = commentApproval.addProposal(stored, { task: error.task, text: input?.text, runId: agentRun === "agent" ? "" : agentRun, runTitle: run?.title || "", homeTaskGid: run?.taskGid || "" });
          if (out.error) throw Object.assign(new Error(out.error), { statusCode: 400 });
          await commentApproval.writeProposals(historicalStore, out.doc);
          sendJson(res, 202, { ok: true, posted: false, pending: true, proposal: out.proposal, message: commentApproval.proposedMessage(out.proposal) });
        } catch (storeError) {
          sendJson(res, Number(storeError?.statusCode) || 502, { ok: false, posted: false, error: `Not posted, and the proposal could not be saved: ${storeError?.message || storeError}` });
        }
        return;
      }
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, code: error?.code || undefined, error: error?.message || "Could not comment in Asana." });
    }
    return;
  }

  // What reaches a colleague is the user's to start, never an agent run's: a content request assigned to someone, a card
  // whose template hands subtasks to others, a project with members. The agent describes it in its hand-back instead.
  if (agentRun && ["asana_content_request", "asana_task_from_template", "asana_project_build"].includes(requestedAction)) {
    sendJson(res, 403, { ok: false, error: "An agent run cannot do this: it reaches colleagues, and the user approves that first. Describe what you would create in your hand-back; the user does it, or approves it in a chat." });
    return;
  }

  // A to-do for the token's owner (My Tasks, optionally in one of the app's projects), with a due date.
  // Always assigned to the token's owner - see createAsanaTask. With parentGid it is an unassigned subtask of one of
  // the owner's own to-dos instead (optionally completed: true) - see createAsanaSubtask.
  if (requestedAction === "asana_task_create") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, task: await createAsanaTask(config, input || {}) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not create the Asana task." });
    }
    return;
  }

  // A change to one of the token owner's own to-dos: name, notes, due date or a time block. Anyone else's
  // task is refused (403) - see updateAsanaTask.
  if (requestedAction === "asana_task_update") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, task: await updateAsanaTask(config, input || {}) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not change the Asana task." });
    }
    return;
  }

  // A content request on the content team's board (Content Production), for a named colleague, with followers
  // who are @-mentioned. Confined to that project - see createAsanaContentRequest.
  if (requestedAction === "asana_content_request") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, task: await createAsanaContentRequest(config, input || {}) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not create the content request." });
    }
    return;
  }

  // A file (the request body itself) attached to a task in one of the app's projects: ?taskGid=&name=, with the
  // file's Content-Type. Up to 4 MB - see attachFileToAsanaTask.
  if (requestedAction === "asana_task_attach") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const buffer = await readRawBody(req, 4 * 1024 * 1024);
      sendJson(res, 200, { ok: true, attachment: await attachFileToAsanaTask(config, { taskGid: req.query?.taskGid, fileName: req.query?.name, contentType: req.headers?.["content-type"], buffer, mineOnly: Boolean(agentRun) }) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not attach the file." });
    }
    return;
  }

  // A card from one of a project's own task templates (e.g. the campaign project's "W??"), with a name and a
  // due date. Only templates belonging to one of the app's projects - see createAsanaTaskFromTemplate.
  if (requestedAction === "asana_task_from_template") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, task: await createAsanaTaskFromTemplate(config, input || {}) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not create the task from the template." });
    }
    return;
  }

  // A new project in one of the token owner's teams, with columns, cards and members. Only ever writes inside a
  // project the token owner owns; sending the same outline again continues a build that stopped - see buildAsanaProject.
  if (requestedAction === "asana_project_build") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, ...(await buildAsanaProject(config, input || {})) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not build the Asana project." });
    }
    return;
  }

  // Move one of the owner's own tasks (or an unassigned subtask of one) into a column of a project the owner owns, with
  // its history - see moveAsanaTaskToProject.
  if (requestedAction === "asana_task_move") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, task: await moveAsanaTaskToProject(config, input || {}) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not move the task." });
    }
    return;
  }

  // Put the open cards of one board column (section) of one of the app's projects in due-date order - see
  // sortAsanaSectionByDueDate. Only the cards' places change.
  if (requestedAction === "asana_section_sort") {
    if (!config.asanaAccessToken) {
      sendJson(res, 503, { ok: false, error: "ASANA_ACCESS_TOKEN is not configured." });
      return;
    }
    try {
      const input = await readJsonBody(req);
      sendJson(res, 200, { ok: true, ...(await sortAsanaSectionByDueDate(config, input || {})) });
    } catch (error) {
      sendJson(res, Number(error?.statusCode) || 502, { ok: false, error: error?.message || "Could not sort the Asana section." });
    }
    return;
  }

  if (!config.openAiApiKey) {
    sendJson(res, 500, { error: "Missing OpenAI API key." });
    return;
  }

  try {
    const rawInput = await readJsonBody(req);
    const action = String(rawInput?.action || "plan").trim().toLowerCase();

    if (action === "review_meta_carousel") {
      const renderedImages = (Array.isArray(rawInput?.renderedImages) ? rawInput.renderedImages : [])
        .filter((value) => /^data:image\/(?:jpeg|png|webp);base64,/i.test(String(value || "")))
        .slice(0, 6);
      if (renderedImages.length < 3 || renderedImages.length > 6) {
        sendJson(res, 400, { error: "Creative Director requires between 3 and 6 rendered carousel cards." });
        return;
      }
      const reviewRequest = buildMetaCreativeReviewPrompt({
        campaign: rawInput?.campaign || {},
        renderedImages,
        iteration: Math.max(1, Math.min(3, Number(rawInput?.iteration || 1)))
      });
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.openAiApiKey}` },
        signal: AbortSignal.timeout(120_000),
        body: JSON.stringify({
          model: config.openAiModel,
          input: reviewRequest,
          text: { format: { type: "json_schema", name: "westpack_meta_creative_review", schema: buildMetaCreativeReviewSchema() } }
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        sendJson(res, response.status, { error: payload?.error?.message || "Meta Creative Director review failed." });
        return;
      }
      sendJson(res, 200, normalizeMetaCreativeReview(
        JSON.parse(extractJsonText(payload)),
        payload.model || config.openAiModel
      ));
      return;
    }

    if (action === "host_email_asset") {
      const account = String(rawInput?.klaviyoAccount || "DK").trim().toUpperCase() || "DK";
      const safeName = String(rawInput?.name || "campaign-email-image.jpg")
        .replace(/[^a-z0-9._-]+/gi, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 100) || "campaign-email-image.jpg";
      const hosted = rawInput?.imageDataUri
        ? await uploadEmailVisualFileToKlaviyo(
            config,
            account,
            decodeCampaignImageDataUri(rawInput.imageDataUri),
            safeName
          )
        : await uploadEmailVisualToKlaviyo(
            config,
            account,
            assertSafeCampaignAssetUrl(rawInput?.sourceUrl || ""),
            safeName
          );
      sendJson(res, 200, {
        ok: true,
        account,
        imageId: hosted.id,
        imageUrl: hosted.imageUrl,
        name: safeName,
        hosted: true
      });
      return;
    }

    // These keep the operator's edits on the server, so a campaign is not tied to one person's
    // browser profile. Loading is a GET and is handled with the other GET actions above.
    // The library holds metadata only. Image bytes go to Klaviyo first, so a record carries a
    // CDN URL rather than the base64 payload that kept the whole library inside one browser.
    if (action === "asset_library_save") {
      try {
        const result = await saveAssetRecord(rawInput?.record || {});
        sendJson(res, 200, { ok: true, record: result.record, count: result.count, store: getAssetLibraryStoreProfile() });
      } catch (error) {
        sendJson(res, 400, { error: error.message || "Campaign asset could not be saved." });
      }
      return;
    }

    if (action === "asset_library_delete") {
      const result = await deleteAssetRecord(rawInput?.campaignKey || "", rawInput?.id || "");
      sendJson(res, 200, { ok: true, count: result.count, store: getAssetLibraryStoreProfile() });
      return;
    }
    if (action === "studio_draft_save") {
      try {
        const record = await writeStudioDraft(rawInput?.campaignKey || "", {
          draft: rawInput?.draft || null,
          metaConfig: rawInput?.metaConfig || null,
          environmentConfig: rawInput?.environmentConfig || null,
          metaAssets: rawInput?.metaAssets || null,
          environmentAssets: rawInput?.environmentAssets || null
        });
        await recordAuditEvent("studio_draft_saved", {
          campaignKey: record.campaignKey,
          campaignTitle: rawInput?.campaignTitle || "",
          operator: rawInput?.operator || ""
        });
        sendJson(res, 200, { ok: true, savedAt: record.savedAt, store: getStudioDraftStoreProfile() });
      } catch (error) {
        // A refused save must say so plainly. Silently keeping only the browser copy is how work
        // gets lost, which is the whole problem this store exists to fix.
        sendJson(res, 413, { error: error.message || "Campaign Studio draft could not be saved." });
      }
      return;
    }

    if (action === "studio_draft_clear") {
      await deleteStudioDraft(rawInput?.campaignKey || "");
      sendJson(res, 200, { ok: true, store: getStudioDraftStoreProfile() });
      return;
    }

    if (action === "campaign_learning_feedback") {
      const result = await recordArtifactLearning({
        type: rawInput?.eventType,
        jobId: rawInput?.jobId,
        editedArtifact: rawInput?.editedArtifact,
        originalArtifact: rawInput?.originalArtifact,
        reason: rawInput?.reason,
        channel: rawInput?.channel,
        metadata: rawInput?.metadata
      });
      sendJson(res, 200, { ok: true, recorded: result.recorded, duplicate: result.duplicate, event: result.event });
      return;
    }

    if (action === "campaign_learning_moderate") {
      const result = await moderateArtifactLearning({
        eventId: rawInput?.eventId,
        operation: rawInput?.operation,
        operatorNote: rawInput?.operatorNote
      });
      sendJson(res, 200, { ok: true, ...result, learning: await getCampaignLearningStatus() });
      return;
    }

    if (action === "assemble_campaign") {
      const assembled = assembleCampaignObject(rawInput);
      sendJson(res, 200, assembled);
      return;
    }

    if (action === "compile_email") {
      const input = normalizeCampaignBrainInput(rawInput?.input || {});
      const email = compileCampaignEmailDraft(input, rawInput?.email || {}, rawInput?.resolvedEmailImageUrls || []);
      sendJson(res, 200, { ok: true, email });
      return;
    }

    if (action === "revise_email_module") {
      const input = normalizeCampaignBrainInput(rawInput?.input || {});
      const module = rawInput?.module && typeof rawInput.module === "object" ? rawInput.module : {};
      const emailContext = rawInput?.emailContext && typeof rawInput.emailContext === "object" ? rawInput.emailContext : {};
      const instruction = String(rawInput?.instruction || "Strengthen this module").trim().slice(0, 500);
      if (!String(module?.headline || module?.body || "").trim()) {
        sendJson(res, 400, { error: "Select a populated email module before using the AI copilot." });
        return;
      }
      const schema = {
        type: "object",
        additionalProperties: false,
        properties: {
          label: { type: "string" },
          headline: { type: "string" },
          body: { type: "string" },
          bullets: { type: "array", maxItems: 5, items: { type: "string" } },
          rationale: { type: "string" }
        },
        required: ["label", "headline", "body", "bullets", "rationale"]
      };
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.openAiApiKey}`
        },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: config.openAiModel,
          input: [
            {
              role: "system",
              content: [{
                type: "input_text",
                text: [
                  "You are Westpack's senior email editor working inside a locked campaign module.",
                  "Revise only the supplied customer-facing module. Preserve factual meaning, language, approved claims and the module's persuasion job.",
                  "Write premium, specific B2B copy. Remove generic filler and repetition. Never invent prices, numbers, guarantees, links, products or environmental claims.",
                  "Do not include notes, placeholders or approval language in label, headline, body or bullets. Keep the label short and editorial.",
                  "Return a complete replacement module and a concise internal rationale. Return strict JSON only."
                ].join(" ")
              }]
            },
            {
              role: "user",
              content: [{
                type: "input_text",
                text: [
                  `Instruction: ${instruction}`,
                  `Campaign: ${JSON.stringify(input)}`,
                  `Email context: ${JSON.stringify(emailContext)}`,
                  `Current module: ${JSON.stringify(module)}`
                ].join("\n\n")
              }]
            }
          ],
          text: { format: { type: "json_schema", name: "westpack_email_module_revision", schema } }
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        sendJson(res, response.status, { error: payload?.error?.message || "Email module revision failed." });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        suggestion: JSON.parse(extractJsonText(payload)),
        instruction,
        model: payload.model || config.openAiModel,
        generatedAt: new Date().toISOString()
      });
      return;
    }

    const input = normalizeCampaignBrainInput(rawInput);

    if (action === "generate_email_visuals") {
      const sourceUrls = await selectReachableCampaignEmailImages(input.assets, 6);
      if (sourceUrls.length < 2) {
        sendJson(res, 400, { error: "Email Visual Composer needs at least two reachable campaign images." });
        return;
      }
      const visualModel = String(rawInput?.visualConfig?.model || "gpt-image-1.5").trim() || "gpt-image-1.5";
      const prompts = buildEmailVisualPrompts(input, rawInput?.plan || null, rawInput?.emailArtifact || null);
      const generationResults = await Promise.all(prompts.map(async (entry) => {
        try {
          const response = await fetch("https://api.openai.com/v1/images/edits", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${config.openAiApiKey}`
            },
            signal: AbortSignal.timeout(150_000),
            body: JSON.stringify({
              model: visualModel,
              images: sourceUrls.slice(0, 6).map((imageUrl) => ({ image_url: imageUrl })),
              prompt: entry.prompt,
              background: "opaque",
              input_fidelity: "high",
              moderation: "auto",
              output_format: "jpeg",
              output_compression: 88,
              quality: "high",
              size: "1536x1024"
            })
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload?.error?.message || `${entry.role} generation failed.`);
          const b64 = String(payload?.data?.[0]?.b64_json || "");
          if (!b64) throw new Error(`${entry.role} generation returned no image.`);
          const dataUri = `data:image/jpeg;base64,${b64}`;
          let hosted = null;
          let uploadError = "";
          try {
            hosted = await uploadEmailVisualToKlaviyo(
              config,
              rawInput?.klaviyoAccount || "DK",
              dataUri,
              `${String(input.title || "campaign").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60)}-${entry.name}`
            );
          } catch (error) {
            uploadError = error.message || "Klaviyo image upload failed.";
          }
          return {
            image: {
              role: entry.role,
              name: entry.name,
              prompt: entry.prompt,
              imageId: hosted?.id || "",
              imageUrl: hosted?.imageUrl || dataUri,
              hosted: Boolean(hosted?.imageUrl),
              uploadError
            },
            error: null
          };
        } catch (error) {
          return {
            image: null,
            error: { role: entry.role, error: error.message || "Email visual generation failed." }
          };
        }
      }));
      const generated = generationResults.map((result) => result.image).filter(Boolean);
      const errors = generationResults.map((result) => result.error).filter(Boolean);

      sendJson(res, 200, {
        input,
        images: generated,
        errors,
        sourceImageCount: sourceUrls.length,
        model: visualModel,
        generatedAt: new Date().toISOString()
      });
      return;
    }

    if (action === "generate_environment_series") {
      const environmentImages = Array.isArray(rawInput?.environmentImages)
        ? rawInput.environmentImages
            .filter((image) => typeof image?.image_url === "string" && image.image_url.trim())
            .slice(0, 6)
        : [];
      const styleReferenceImage = rawInput?.styleReferenceImage && typeof rawInput.styleReferenceImage?.image_url === "string" && rawInput.styleReferenceImage.image_url.trim()
        ? rawInput.styleReferenceImage
        : null;

      if (!environmentImages.length) {
        sendJson(res, 400, { error: "Environment generation needs at least one source image." });
        return;
      }

      const environmentPlan = buildCampaignEnvironmentSeries(
        input,
        rawInput?.environmentConfig || {},
        rawInput?.plan || null,
        rawInput?.metaArtifact || null,
        environmentImages.length,
        environmentImages
      );
      const environmentModel = String(rawInput?.environmentConfig?.model || "gpt-image-1.5").trim() || "gpt-image-1.5";
      const generatedImages = [];
      const generationErrors = [];

      for (let index = 0; index < environmentImages.length; index += 1) {
        const image = environmentImages[index];
        const promptEntry = environmentPlan.prompts[index] || environmentPlan.prompts[0];

        for (const format of environmentPlan.selectedFormats || ["portrait"]) {
          try {
            const response = await fetch("https://api.openai.com/v1/images/edits", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${config.openAiApiKey}`
              },
              signal: AbortSignal.timeout(150_000),
              body: JSON.stringify({
                model: environmentModel,
                images: [
                  {
                    image_url: image.image_url
                  },
                  ...(styleReferenceImage
                    ? [{
                        image_url: styleReferenceImage.image_url
                      }]
                    : [])
                ],
                prompt: [
                  promptEntry?.prompt || environmentPlan.summary,
                  `Output format target: ${format}.`,
                  styleReferenceImage
                    ? "A second approved environment reference image is attached. Match its world-building, lighting language, styling restraint and overall campaign cohesion while still preserving the product from the primary source image."
                    : "",
                  format === "square"
                    ? "Compose for a 1:1 campaign crop with strong centered readability."
                    : format === "landscape"
                      ? "Compose for a calm horizontal editorial crop with protected edge space."
                      : "Compose for a vertical social crop with safe top and bottom breathing room."
                ].join("\n"),
                background: environmentPlan.backgroundMode === "transparent" ? "transparent" : "opaque",
                input_fidelity: "high",
                moderation: "auto",
                output_format: "png",
                quality: environmentPlan.quality,
                size: format === "square" ? "1024x1024" : format === "landscape" ? "1536x1024" : "1024x1536"
              })
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
              throw new Error(payload?.error?.message || `Environment image generation failed for image ${index + 1} (${format}).`);
            }

            const generated = Array.isArray(payload?.data) ? payload.data[0] : null;
            const b64 = generated?.b64_json || "";
            if (!b64) {
              throw new Error(`Environment image response was empty for image ${index + 1} (${format}).`);
            }

            generatedImages.push({
              index: index + 1,
              format,
              name: image?.name || `environment-${index + 1}.png`,
              prompt: promptEntry?.prompt || "",
              role: promptEntry?.role || "",
              imageUrl: `data:image/png;base64,${b64}`
            });
          } catch (error) {
            generationErrors.push({
              index: index + 1,
              format,
              name: image?.name || `environment-${index + 1}.png`,
              error: error.message || "Environment generation failed."
            });
          }
        }
      }

      sendJson(res, 200, {
        input,
        environmentPlan,
        images: generatedImages,
        errors: generationErrors,
        model: environmentModel,
        generatedAt: new Date().toISOString()
      });
      return;
    }

    if (!input.objective && !input.source.body && !input.source.html) {
      sendJson(res, 400, {
        error: "Campaign brain needs at least an objective or some source content."
      });
      return;
    }

    const metaMasterImageUrls = action === "generate_meta_from_master"
      ? await selectReachableCampaignEmailImages(input.assets, 8)
      : [];
    const masterVisualImages = action === "generate_meta_from_master"
      ? await selectReachableCampaignEmailImages(extractMasterVisualUrls(input.source?.html), 4)
      : [];
    if (action === "generate_meta_from_master" && metaMasterImageUrls.length < 2) {
      sendJson(res, 400, { error: "Meta from Master needs at least two reachable Asana images." });
      return;
    }

    const metaIntelligenceBlock = buildMetaIntelligencePromptBlock(await readHistoricalIntelligence());
    const requestPayload = (() => {
      if (action === "generate_meta_from_master") {
        const { prompt, memoryReferences, sourceDesignAudit } = buildMetaFromMasterPrompt(input, metaMasterImageUrls, metaIntelligenceBlock, {
          selectedRouteId: rawInput?.selectedRouteId,
          qualityReview: rawInput?.qualityReview,
          masterVisualImages
        });
        return {
          prompt,
          memoryReferences,
          sourceDesignAudit,
          schemaName: "westpack_meta_from_master",
          schema: buildMetaFromMasterSchema()
        };
      }

      if (action === "suggest_carousel_cards") {
        const { prompt, memoryReferences } = buildCampaignCarouselSuggestionsPrompt(
          input,
          rawInput?.plan || null,
          rawInput?.metaArtifact || null,
          rawInput?.cardCount || 0,
          Array.isArray(rawInput?.cardPlan) ? rawInput.cardPlan : [],
          Array.isArray(rawInput?.carouselImages) ? rawInput.carouselImages : [],
          metaIntelligenceBlock
        );
        return {
          prompt,
          memoryReferences,
          schemaName: "westpack_campaign_carousel_cards",
          schema: buildCampaignCarouselSuggestionSchema()
        };
      }

      if (action === "generate_artifacts") {
        const { prompt, memoryReferences } = buildCampaignArtifactsPrompt(input, rawInput?.plan || null, null, metaIntelligenceBlock);
        return {
          prompt,
          memoryReferences,
          schemaName: "westpack_campaign_artifacts",
          schema: buildCampaignArtifactSchema()
        };
      }

      const { prompt, memoryReferences } = buildCampaignBrainPrompt(input);
      return {
        prompt,
        memoryReferences,
        schemaName: "westpack_campaign_brain",
        schema: buildCampaignBrainSchema()
      };
    })();

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.openAiApiKey}`
      },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: config.openAiModel,
        input: requestPayload.prompt,
        text: {
          format: {
            type: "json_schema",
            name: requestPayload.schemaName,
            schema: requestPayload.schema
          }
        }
      })
    });

    const payload = await response.json();
    if (!response.ok) {
      sendJson(res, response.status, {
        error: payload?.error?.message || "Campaign brain request failed."
      });
      return;
    }

    const parsed = JSON.parse(extractJsonText(payload));
    if (action === "generate_meta_from_master") {
      sendJson(res, 200, normalizeMetaFromMasterResult(
        input,
        parsed,
        payload.model || config.openAiModel,
        requestPayload.memoryReferences || [],
        metaMasterImageUrls,
        requestPayload.sourceDesignAudit,
        masterVisualImages
      ));
      return;
    }

    if (action === "suggest_carousel_cards") {
      sendJson(res, 200, {
        input,
        plan: rawInput?.plan || null,
        metaArtifact: rawInput?.metaArtifact || null,
        cards: Array.isArray(parsed?.cards) ? parsed.cards : [],
        primaryText: String(parsed?.primaryText || ""),
        headline: String(parsed?.headline || ""),
        description: String(parsed?.description || ""),
        cta: String(parsed?.cta || "LEARN_MORE"),
        guidance: Array.isArray(parsed?.guidance) ? parsed.guidance : [],
        memoryReferences: requestPayload.memoryReferences || [],
        model: payload.model || config.openAiModel,
        generatedAt: new Date().toISOString()
      });
      return;
    }

    if (action === "generate_artifacts") {
      const resolvedEmailImageUrls = await selectReachableCampaignEmailImages(input.assets, 4);
      sendJson(res, 200, normalizeCampaignArtifactResult(input, rawInput?.plan || null, parsed, payload.model || config.openAiModel, requestPayload.memoryReferences, resolvedEmailImageUrls));
      return;
    }

    sendJson(res, 200, normalizeCampaignBrainResult(input, parsed, payload.model || config.openAiModel, requestPayload.memoryReferences));
  } catch (error) {
    sendJson(res, Number(error?.statusCode) || 500, {
      error: error.message || "Campaign brain failed."
    });
  }
};

module.exports.decodeCampaignImageDataUri = decodeCampaignImageDataUri;
module.exports.assertSafeCampaignAssetUrl = assertSafeCampaignAssetUrl;
module.exports.fetchCampaignAssetSafely = fetchCampaignAssetSafely;
module.exports.proxyCampaignAsset = proxyCampaignAsset;
module.exports.downloadCampaignAssetFile = downloadCampaignAssetFile;
