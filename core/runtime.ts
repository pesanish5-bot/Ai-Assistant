import path from "node:path";
import { randomUUID } from "node:crypto";
import { apiKeyVariable, loadConfig, type BakshiConfig } from "./config.ts";
import { BrainChangedError, ConversationBrain, safeToolError, type BrainToolCatalog, type ReplyNews } from "./brain.ts";
import { ConversationMemory } from "./conversationMemory.ts";
import { openConversation } from "./conversationStore.ts";
import { createBrainVaultTool } from "./integrations/brainVault.ts";
import { GeminiGenerateProvider, ModelProviderError, searchRefusal, type LanguageModelProvider, type LanguageModelRequest, type ProviderHealth } from "./llm.ts";
import { createBrainProviderStack, type BrainProviderStack } from "./providers.ts";
import { brainChoicePath, configWithBrainChoice, readBrainChoice, writeBrainChoice } from "./brainChoice.ts";
import { selectModelTier } from "./modelRouter.ts";
import { FileJournal, MemoryJournal, type Journal } from "./journal.ts";
import { createActivityRecallTool } from "./integrations/memory.ts";
import { createProjectCommandTool, createProjectStatusTool } from "./integrations/developer.ts";
import { createPatchTools } from "./integrations/patches.ts";
import { createDocumentTool } from "./integrations/documents.ts";
import { createFileTools } from "./integrations/files.ts";
import { createYoutubeMusic } from "./integrations/youtubeMusic.ts";
import { loadComputerAllowlist } from "./integrations/allowlist.ts";
import { TurnMetrics, type TurnMetric } from "./metrics.ts";
import { readVoiceStatus } from "./voiceStatus.ts";
import { readFeatures, type FeatureKey } from "./features.ts";
import { createMemorySkill } from "./skills/memorySkill.ts";
import { createGitHubActivityTool, createGitHubMetricsTool } from "./integrations/github.ts";
import { createWorkspaceOutlineTool } from "./integrations/workspace.ts";
import { createDesktopAppsTool } from "./integrations/desktop.ts";
import {
  createAndroidAppOpenTool,
  createAndroidBatteryTool,
  createAndroidMediaKeyTool,
  createAndroidStatusTool,
} from "./integrations/android.ts";
import {
  createAppOpenTool,
  createMediaPlayTool,
  createWindowFocusTool,
} from "./integrations/computerActions.ts";
import { createWebSearchTool, type WebResolver } from "./integrations/web.ts";
import { createBrowserReadTool, loadBrowserAllowlist } from "./integrations/browser.ts";
import { BrowserHelper } from "./browserHelper.ts";
import { BrowserJob } from "./browserJob.ts";
import { PcJob } from "./pcJob.ts";
import { OwnerTab } from "./ownerTab.ts";
import { Desktop } from "./integrations/openOnPc.ts";
import { OwnBrowser } from "./integrations/ownBrowser.ts";
import { ScreenWatch, WATCH_PROMPT } from "./screenWatch.ts";
import { SiteWatch } from "./siteWatch.ts";
import { StudyFiles } from "./studyFiles.ts";
import { StudyPapers } from "./studyPapers.ts";
import { brainFailureMessage } from "./brainFailure.ts";
import { Heart } from "./heart.ts";
import { StudyMode } from "./studyMode.ts";
import { StudyPlan } from "./studyPlan.ts";
import { Colleges } from "./colleges.ts";
import { LiveFacts } from "./liveFacts.ts";
import { Openings } from "./openings.ts";
import { Together } from "./together.ts";
import { createTogetherSkill } from "./skills/togetherSkill.ts";
import { captureScreenJpeg, createScreenShare, geminiScreenDescriber, STUDY_PAGE_PROMPT, prewarmScreenCapture } from "./integrations/vision.ts";
import { frontEyes, windowsEyes } from "./integrations/windowEyes.ts";
import { bakshiVersion } from "./version.ts";
import { createWindowTextShare } from "./integrations/windowText.ts";
import { createUiActionShare } from "./integrations/uiAction.ts";
import { createClipboardShare } from "./integrations/clipboard.ts";
import { warmWindowsHelper } from "./integrations/windowsHelper.ts";
import { createFileReminderStore } from "./reminders.ts";
import { createReminderSkill } from "./skills/reminderSkill.ts";
import { createVoiceSettingsSkill } from "./skills/voiceSettingsSkill.ts";
import { readVoiceTuning } from "./voiceTuning.ts";
import { ConsoleLogger, type Logger } from "./observability.ts";
import { AppendOnlyActionLog, type ActionLog } from "./actionLog.ts";
import { getInteractionStateProjector } from "./interactionState.ts";
import { promptNativeWriteApproval } from "./nativeWritePrompt.ts";
import {
  JsonFilePermissionGrantStore,
  PermissionConfirmationError,
  PermissionRequiredError,
  PermissionService,
  type PermissionChallenge,
} from "./permissions.ts";
import { createInboxSkill } from "./skills/inboxSkill.ts";
import { createMetricsSkill } from "./skills/metricsSkill.ts";
import { createPlanSkill } from "./skills/planSkill.ts";
import { createTimeSkill } from "./skills/timeSkill.ts";
import { SkillRegistry } from "./skills/registry.ts";
import { IntentRouter, withoutPoliteLead, type RouteDecision } from "./skills/router.ts";
import { createTrendsSkill } from "./skills/trendsSkill.ts";
import { renderSections, type SkillExecutionContext, type SkillResult } from "./skills/types.ts";
import { createVaultSkill } from "./skills/vaultSkill.ts";
import { createProfileSkill } from "./skills/profileSkill.ts";
import { createTeacherSkill } from "./skills/teacherSkill.ts";
import { createCoachSkill } from "./skills/coachSkill.ts";
import { formatCompanionGuidance, loadCompanionProfile } from "./companionProfile.ts";
import { ToolRegistry, type ToolDefinition } from "./tools.ts";
import { calendarDate, MarkdownVault, type Vault } from "./vault.ts";
import { PcPlanApproval } from "./pcPlanApproval.ts";

export interface RuntimeRequest {
  message: string;
  confirmationId?: string;
  rememberPermission?: boolean;
  sessionId?: string;
  source?: "text" | "voice";
  /** Voice only: the words of the previous reply the user heard before talking over it. */
  interruptedReply?: string;
}

export type RuntimeResponse =
  | {
      status: "ok";
      requestId: string;
      route: RouteDecision;
      human: string;
      output: SkillResult<unknown>;
    }
  | {
      status: "confirmation_required";
      requestId: string;
      route: RouteDecision;
      confirmation: PermissionChallenge;
    }
  | {
      status: "unsupported";
      requestId: string;
      human: string;
    }
  | {
      status: "error";
      requestId: string;
      human: string;
    };

interface RuntimeDependencies {
  config?: BakshiConfig;
  vault?: Vault;
  permissions?: PermissionService;
  logger?: Logger;
  provider?: LanguageModelProvider;
  journal?: Journal;
  readClipboard?: () => Promise<string | null>;
  /** Model calls of the configured brain (tests). */
  fetcher?: typeof fetch;
  ownBrowser?: OwnBrowser;
  /** Address lookups for the owner's own tabs (tests). */
  resolver?: WebResolver;
}

/** Preserve the existing trusted PC-plan Stop entry point for the browser too. */
class BrowserPcPlanApproval extends PcPlanApproval {
  private readonly browser: OwnBrowser;
  private readonly ownerTab: OwnerTab;
  constructor(config: BakshiConfig, logger: Logger, actionLog: ActionLog, browser: OwnBrowser, ownerTab: OwnerTab) {
    // Pass the browser on: without it every browser step in an approved plan is refused (T-115).
    super(config, logger, actionLog, undefined, browser);
    this.browser = browser;
    this.ownerTab = ownerTab;
  }

  override stop(id?: string, spokenAt?: number): boolean {
    const stoppedPlan = super.stop(id, spokenAt);
    const stoppedTab = this.ownerTab.stop(spokenAt);
    return this.browser.stop(spokenAt) || stoppedTab || stoppedPlan;
  }
}

/** The brain the HUD menu switches (D-105): the next turn uses the new one, no restart. */
class SwitchableProvider implements LanguageModelProvider {
  current: LanguageModelProvider;
  constructor(current: LanguageModelProvider) { this.current = current; }
  get id() { return this.current.id; }
  get model() { return this.current.model; }
  generate(request: LanguageModelRequest) { return this.current.generate(request); }
  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    const current = this.current;
    if (current.streamText) yield* current.streamText(request);
    else yield (await current.generate(request)).text;
  }
  healthCheck(): Promise<ProviderHealth> {
    return this.current.healthCheck?.() ?? Promise.resolve({ ok: true, provider: this.current.id, model: this.current.model ?? "", latencyMs: 0 });
  }
}

// Conservative exclusions even for users who enable journal excerpts.
/** "Remember, after each topic we solve its tutorial": a rule for the lessons, so it belongs in the study plan and not in a note. */
const LESSON_RULE = /^remember\b(?=.*\b(?:every|each|whatever|whichever|whenever|always|after|before|from now on)\b)(?=.*\b(?:stud(?:y|ying)|lessons?|teach|units?|topics?|tutorials?|chapters?)\b)/is;
const BETWEEN_US: RouteDecision = { target: { type: "skill", id: "together" }, score: 100, matchedPhrase: "together" };
const PRIVATE_TURN = /\b(?:do not|don['’]?t|never)\s+(?:remember|save|record|log|store)\b/i;
const SENSITIVE_TEXT = /\b(?:password|passphrase|otp|api[ _-]?key|auth(?:entication)? token|access token|bearer|secret|sk-[\w-]{12,}|AIza[\w-]{20,}|gh[pousr]_[\w]{15,})/i;


/** Strip credential-shaped spans and collapse whitespace for journal storage. */
function scrubJournalText(text: string): string {
  return text
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{15,})\b/g, "[redacted]")
    .replace(/\b(?:password|passphrase|otp|api[ _-]?key|auth(?:entication)? token|access token|bearer\s+\S+|secret)\b/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
}

function clipJournalText(text: string, limit: number): string {
  const cleaned = scrubJournalText(text);
  if (!cleaned) return "";
  return cleaned.length > limit ? `${cleaned.slice(0, Math.max(0, limit - 1))}…` : cleaned;
}

interface MorningData {
  inbox: unknown;
  metrics: unknown;
  trends: unknown;
  plan: unknown;
}

export class BakshiRuntime {
  readonly config: BakshiConfig;
  readonly vault: Vault;
  readonly permissions: PermissionService;
  readonly logger: Logger;
  readonly tools: ToolRegistry;
  readonly skills: SkillRegistry;
  readonly router: IntentRouter;
  readonly conversation: ConversationMemory;
  readonly journal: Journal;
  readonly metrics = new TurnMetrics();
  readonly pcPlans: PcPlanApproval;
  readonly ownBrowser: OwnBrowser;
  readonly browserJob?: BrowserJob;
  readonly pcJob?: PcJob;
  /** The extension in the owner's own browser, and what Bakshi does with it. */
  readonly browserHelper: BrowserHelper;
  readonly ownerTab: OwnerTab;
  private readonly desktop: Desktop;
  readonly studyFiles: StudyFiles;
  readonly studyPapers: StudyPapers;
  readonly studyPlan: StudyPlan;
  readonly together: Together;
  readonly studyMode: StudyMode;
  readonly siteWatch?: SiteWatch;
  readonly heart?: Heart;
  private readonly brain?: ConversationBrain;
  private providerStack?: BrainProviderStack;
  private readonly switchable?: SwitchableProvider;
  private readonly fetcher?: typeof fetch;
  private chosenModel: string | null = null;
  private readonly journalEnabled: boolean;

  constructor(dependencies: RuntimeDependencies = {}) {
    this.config = dependencies.config ?? loadConfig();
    this.vault = dependencies.vault ?? new MarkdownVault(this.config.vaultDir, { timezone: this.config.timezone });
    const actionLog = new AppendOnlyActionLog(this.config.dataDir);
    this.permissions =
      dependencies.permissions ??
      createDefaultPermissionService(this.config.dataDir, actionLog);
    this.logger = dependencies.logger ?? new ConsoleLogger({ debug: this.config.debug === true });
    this.ownBrowser = dependencies.ownBrowser ?? new OwnBrowser({ dataDir: this.config.dataDir, actionLog, logger: this.logger });
    this.browserHelper = new BrowserHelper({ dataDir: this.config.dataDir, resolver: dependencies.resolver });
    this.ownerTab = new OwnerTab({ helper: this.browserHelper, job: () => this.browserJob, actionLog, logger: this.logger, resolver: dependencies.resolver });
    this.pcPlans = new BrowserPcPlanApproval(this.config, this.logger, actionLog, this.ownBrowser, this.ownerTab);
    this.conversation = openConversation(this.config.dataDir);
    this.journalEnabled = this.config.memory?.journalEnabled ?? true;
    this.journal = dependencies.journal ?? (this.journalEnabled
      ? new FileJournal(this.config.dataDir, {
          timezone: this.config.timezone,
          retentionDays: this.config.memory?.journalRetentionDays ?? 30,
        })
      : new MemoryJournal({ enabled: false }));
    // Retention is enforced at startup; a failure here must not block the assistant.
    void this.journal.prune().catch(() => undefined);
    this.tools = new ToolRegistry(this.permissions, this.logger, {
      defaultTimeoutMs: this.config.agent?.toolTimeoutMs ?? 30_000,
    });
    this.tools.register(createActivityRecallTool(this.journal));
    this.tools.register(createProjectStatusTool(this.config.dataDir));
    this.tools.register(createProjectCommandTool(this.config.dataDir));
    if (this.config.patchToolsEnabled === true) {
      const patches = createPatchTools(this.config.dataDir);
      this.tools.register(patches.propose);
      this.tools.register(patches.apply);
      this.tools.register(patches.undo);
    }
    this.tools.register(createGitHubMetricsTool(this.config));
    this.tools.register(createGitHubActivityTool(this.config));
    this.tools.register(createBrainVaultTool(this.vault));
    this.tools.register(createWorkspaceOutlineTool(process.cwd()));
    this.tools.register(createDesktopAppsTool());
    this.tools.register(createAndroidStatusTool());
    this.tools.register(createAndroidBatteryTool());
    this.tools.register(createAndroidAppOpenTool(this.config.dataDir));
    this.tools.register(createAndroidMediaKeyTool());
    this.tools.register(createAppOpenTool(this.config.dataDir));
    this.tools.register(createMediaPlayTool(this.config.dataDir));
    this.tools.register(createWindowFocusTool(this.config.dataDir));
    this.tools.register(createWebSearchTool(this.config.web?.braveSearchApiKey));
    this.tools.register(createBrowserReadTool(this.config.dataDir));
    this.ownBrowser.registerTools(this.tools);
    this.ownerTab.registerTool(this.tools);
    this.desktop = new Desktop({ dataDir: this.config.dataDir });
    this.desktop.registerTool(this.tools);
    // Computer use step 1: one screenshot per request, trusted approval every
    // time (see core/integrations/vision.ts).
    const vision = this.config.screenShare;
    const pageDescriber = vision && geminiScreenDescriber(vision.apiKey, vision.model, STUDY_PAGE_PROMPT, 4_096);
    this.studyPlan = new StudyPlan({ dataDir: this.config.dataDir, timezone: this.config.timezone });
    const openings = new Openings();
    this.together = new Together({ dataDir: this.config.dataDir, timezone: this.config.timezone, openings, tell: (text, details) => tellOwner(text, details),
      remind: (text, fireAt) => createFileReminderStore(this.config.dataDir).create({ kind: "reminder", text, fireAt }),
      around: () => {
        const left = this.studyPlan.calendar().exams.flatMap(({ left }) => left !== null && left >= 0 ? [left] : []);
        return { ...(left.length ? { examIn: Math.min(...left) } : {}), worried: !!this.heart?.view().worry, lastExam: this.studyPlan.lastExam() };
      } });
    // Spoken like a reminder and kept in the chat.
    const tellOwner = async (text: string, details = "") => {
      this.conversation.add("local", "assistant", [text, details].filter(Boolean).join(" "), "text", true);
      await createFileReminderStore(this.config.dataDir).create({ kind: "reminder", text, fireAt: new Date(Date.now() + 2_000) });
    };
    this.studyMode = new StudyMode({ eyes: frontEyes, about: () => this.studyPlan.next(), tell: async text => {
      // Which site was open is not sent to the model, and a late call-back helps nobody.
      this.conversation.add("local", "assistant", text, "text");
      await createFileReminderStore(this.config.dataDir).create({ kind: "reminder", text, fireAt: new Date(Date.now() + 1_000), expiresAt: new Date(Date.now() + 90_000) });
    } });
    this.studyFiles = new StudyFiles({ dataDir: this.config.dataDir, describe: () => pageDescriber && (jpeg => pageDescriber(jpeg, "")) });
    // Same model and key as the talk, with room for whole answers.
    const paperModel = vision && new GeminiGenerateProvider({ ...vision, timeoutMs: 180_000, maxOutputTokens: 16_384 }, dependencies.fetcher);
    this.studyPapers = new StudyPapers({ dataDir: this.config.dataDir, material: request => this.studyFiles.material(request), tell: tellOwner,
      model: () => dependencies.provider ?? paperModel ?? this.switchable?.current });
    const screenShare = this.config.screenShare
      ? createScreenShare({
          capture: captureScreenJpeg,
          describe: geminiScreenDescriber(this.config.screenShare.apiKey, this.config.screenShare.model),
        })
      : undefined;
    if (screenShare) this.registerFeatureTool("screenShare", screenShare.tool);
    // "Watch this and tell me when it's done": one approval per watch (docs/LIVE-SCREEN-PLAN.md, D-148).
    const screenWatch = vision
      ? new ScreenWatch({
          eyes: windowsEyes,
          judge: geminiScreenDescriber(vision.apiKey, vision.model, WATCH_PROMPT, 1_024),
          enabled: () => readFeatures(this.config).screenShare.enabled,
          tell: tellOwner,
        })
      : undefined;
    if (screenWatch) this.registerFeatureTool("screenShare", screenWatch.tool);
    // Step 2: read an allowlisted app window's text, approved each time.
    const windowText = this.config.windowReadEnabled
      ? createWindowTextShare({ loadAllowlist: () => loadComputerAllowlist(this.config.dataDir) })
      : undefined;
    if (windowText) this.registerFeatureTool("windowRead", windowText.tool);
    // Step 3: one approved click/type on the exact control found in an allowlisted app.
    const uiAction = this.config.uiActionEnabled
      ? createUiActionShare({ loadAllowlist: () => loadComputerAllowlist(this.config.dataDir) })
      : undefined;
    if (uiAction) this.registerFeatureTool("uiAction", uiAction.tool);
    const clipboard = this.config.clipboardReadEnabled
      ? createClipboardShare({ read: dependencies.readClipboard })
      : undefined;
    if (clipboard) this.registerFeatureTool("clipboardRead", clipboard.tool);
    // Start the shared PowerShell helper without reading any clipboard content.
    if (screenShare || windowText || uiAction || clipboard) {
      warmWindowsHelper();
      if (screenShare || windowText || uiAction) void prewarmScreenCapture();
    }
    // An injected provider (tests) bypasses the configured stack entirely.
    this.fetcher = dependencies.fetcher;
    if (!dependencies.provider && this.config.openRouterApiKey) {
      this.chosenModel = readBrainChoice(brainChoicePath(this.config.dataDir));
    }
    this.providerStack = dependencies.provider
      ? undefined
      : this.buildProviderStack(this.chosenModel)
        ?? (this.chosenModel ? this.buildProviderStack(this.chosenModel = null) : undefined);
    if (this.providerStack) this.switchable = new SwitchableProvider(this.providerStack.provider);
    const provider = dependencies.provider ?? this.switchable;
    const tiers = {
      reasoning: Boolean(this.config.brainTiers?.reasoning),
      coding: Boolean(this.config.brainTiers?.coding),
    };
    if (provider) {
      this.siteWatch = new SiteWatch({ dataDir: this.config.dataDir, browser: this.ownBrowser, model: () => this.switchable?.current ?? provider,
        remind: text => createFileReminderStore(this.config.dataDir).create({ kind: "reminder", text, fireAt: new Date(Date.now() + 2_000) }) });
      const reminders = createFileReminderStore(this.config.dataDir);
      this.heart = new Heart({ dataDir: this.config.dataDir, model: () => this.switchable?.current ?? provider,
        remind: { create: (text, fireAt) => reminders.create({ kind: "reminder", text, fireAt }), cancel: id => reminders.cancel(id) } });
      this.browserJob = new BrowserJob({ browser: this.ownBrowser, model: () => this.switchable?.current ?? provider,
        tell: tellOwner });
      this.browserJob.registerTool(this.tools);
      const files = createFileTools(this.config.dataDir);
      const siteJobs = this.browserJob;
      this.pcJob = new PcJob({ files, documents: createDocumentTool(files, undefined, { courseFile: (name) => this.studyFiles.path(name) }), desktop: this.desktop,
        website: { known: url => this.ownBrowser.mayDoJobs(url), step: (input, asked) => siteJobs.step(input, asked), stop: () => { this.ownBrowser.stop(); } },
        model: () => this.switchable?.current ?? provider, tell: tellOwner,
        log: (step, result) => this.logger.log(result === "yes" ? "info" : "warn", "pc_job.step", { step, result }) });
      this.pcJob.registerTool(this.tools);
      this.brain = new ConversationBrain(() => this.switchable?.current ?? provider, this.tools, {
        maxToolSteps: this.config.agent?.maxToolSteps ?? 4,
        timezone: this.config.timezone,
        geminiSearchEnabled: () => readFeatures(this.config).webSearch.enabled && Date.now() > searchRefusal.until,
        ...(this.providerStack?.routed ? {
          tierFor: (message, source) => {
            const decision = selectModelTier(message, source, tiers);
            if (decision.tier !== "fast") this.logger.log("info", "brain.tier_selected", { tier: decision.tier, reason: decision.reason });
            return decision.tier;
          },
        } : {}),
        catalog: () => this.toolCatalog(),
        ...(screenShare ? { screen: screenShare } : {}),
        ...(screenWatch ? {
          watch: screenWatch,
          seeingProvider: new GeminiGenerateProvider({ ...vision!, timeoutMs: this.config.brain?.timeoutMs ?? 30_000, maxOutputTokens: this.config.brain?.maxOutputTokens ?? 2_048 }, this.fetcher),
        } : {}),
        ...(windowText ? { windowText } : {}),
        ...(uiAction ? { uiAction } : {}),
        ...(clipboard ? { clipboard } : {}),
        // Offered only once <dataDir>/config/file-folders.json lists allowed folders (D-123).
        files,
        pcJob: this.pcJob,
        openKnownSite: (url) => this.ownBrowser.openKnown(url),
        siteJob: (input) => this.browserJob!.startKnown(input),
        goOnSiteJob: () => this.browserJob!.goOn(),
        desktop: this.desktop,
        ownerTab: this.ownerTab,
        talkLanguage: () => readVoiceTuning(path.join(this.config.dataDir, "state", "voice-tuning.json")).talkLanguage ?? "auto",
        setReminder: async (minutes, text) => {
          const { fireAt } = await createFileReminderStore(this.config.dataDir)
            .create({ kind: "reminder", text, fireAt: new Date(Date.now() + minutes * 60_000) });
          return { succeeded: true, minutes, text, fireAt, note: "Spoken while Bakshi is running, Voice is on and the PC is unlocked." };
        },
        // D-134: offered once the own browser is on and music.youtube.com is allowed.
        youtubeMusic: createYoutubeMusic(this.ownBrowser),
        checkAccount: (input) => this.ownBrowser.checkSite(input),
        studyFiles: (request) => this.studyFiles.answer(request),
        studyPlan: this.studyPlan,
        studyMode: this.studyMode,
        together: this.together,
        colleges: new Colleges(),
        openings,
        liveFacts: new LiveFacts({ timezone: this.config.timezone }),
        heart: this.heart,
        studyPapers: this.studyPapers,
        studyLesson: this.studyFiles,
        courseFile: (name) => this.studyFiles.path(name),
      });
    }

    this.skills = new SkillRegistry();
    this.skills.register(createMemorySkill(this.journal, this.journalEnabled));
    this.skills.register(createVaultSkill());
    this.skills.register(createTogetherSkill(this.together));
    this.skills.register(createInboxSkill());
    this.skills.register(createMetricsSkill());
    this.skills.register(createTrendsSkill());
    this.skills.register(createPlanSkill());
    this.skills.register(createTimeSkill());
    this.skills.register(createVoiceSettingsSkill());
    this.skills.register(createReminderSkill());
    this.skills.register(createProfileSkill());
    this.skills.register(createTeacherSkill(provider));
    this.skills.register(createCoachSkill());

    this.router = new IntentRouter(this.skills);
    this.router.registerWorkflow(
      "morning",
      [
        {
          phrases: [
            "good morning",
            "start my day",
            "daily operating brief",
            "suprabhat",
            "शुभ प्रभात",
            "শুভ সকাল",
            "সকালের ব্রিফ",
          ],
          weight: 15,
        },
        { phrases: ["give me my morning brief", "morning briefing", "मेरा मॉर्निंग ब्रीफ", "আমার মর্নিং ব্রিফ"], weight: 13 },
      ],
      5,
    );
  }

  private async executeSkill(
    id: string,
    request: RuntimeRequest,
    requestId: string,
    now: Date,
    priorResults: Map<string, SkillResult<unknown>>,
  ): Promise<SkillResult<unknown>> {
    const skill = this.skills.get(id);
    const context: SkillExecutionContext = {
      message: request.message,
      requestId,
      ...(request.confirmationId ? { confirmationId: request.confirmationId } : {}),
      ...(request.rememberPermission === true ? { rememberPermission: true } : {}),
      now,
      config: this.config,
      vault: this.vault,
      tools: this.tools,
      logger: this.logger,
      priorResults,
    };
    const startedAt = performance.now();
    this.logger.log("info", "skill.started", { requestId, skill: id });
    try {
      const output = await skill.execute(context);
      priorResults.set(id, output);
      this.logger.log("info", "skill.completed", {
        requestId,
        skill: id,
        durationMs: Math.round(performance.now() - startedAt),
      });
      return output;
    } catch (error) {
      this.logger.log(error instanceof PermissionRequiredError ? "info" : "error", "skill.failed", {
        requestId,
        skill: id,
        durationMs: Math.round(performance.now() - startedAt),
        error: error instanceof PermissionRequiredError ? "permission_required" : error instanceof Error ? error.message : "Unknown skill failure",
      });
      throw error;
    }
  }

  private async executeMorning(
    request: RuntimeRequest,
    requestId: string,
    now: Date,
  ): Promise<SkillResult<MorningData>> {
    const priorResults = new Map<string, SkillResult<unknown>>();
    const trends = await this.executeSkill("trends", request, requestId, now, priorResults);
    const metrics = await this.executeSkill("metrics", request, requestId, now, priorResults);
    const inbox = await this.executeSkill("inbox", request, requestId, now, priorResults);
    const plan = await this.executeSkill("plan", request, requestId, now, priorResults);
    const planItems = plan.sections.find((section) => section.title === "Today")?.items ?? [];
    const inboxItems = inbox.data && typeof inbox.data === "object" && Array.isArray((inbox.data as Record<string, unknown>).items)
      ? ((inbox.data as Record<string, unknown>).items as Array<Record<string, unknown>>)
          .map((item) => (typeof item.summary === "string" ? item.summary : ""))
          .filter(Boolean)
      : [];
    const trendItems = trends.sections
      .filter((section) => section.title === "New developments" || section.title === "Important changes")
      .flatMap((section) => section.items);
    const numberItems = metrics.sections.find((section) => section.title === "Important numbers")?.items ?? [];
    const warnings = [...new Set([...inbox.warnings, ...metrics.warnings, ...trends.warnings, ...plan.warnings])];
    const output: SkillResult<MorningData> = {
      skill: "morning",
      timestamp: now.toISOString(),
      summary: "Your daily operating brief is ready.",
      sections: [
        { title: "Today", items: planItems },
        { title: "Needs attention", items: inboxItems },
        { title: "What's changed", items: trendItems },
        { title: "Numbers", items: numberItems },
      ],
      data: { inbox: inbox.data, metrics: metrics.data, trends: trends.data, plan: plan.data },
      warnings,
    };
    await this.vault.writeOutput({
      kind: "briefing",
      type: "morning-brief",
      topic: "morning-brief",
      title: `Morning brief ${calendarDate(now, this.config.timezone)}`,
      summary: "The combined daily brief from Inbox, Metrics, Trends, and Plan.",
      content: renderSections(output.summary, output.sections),
      tags: ["briefing", "morning"],
      data: { skills: ["inbox", "metrics", "trends", "plan"] },
    });
    return output;
  }

  /** Recheck after the approval await, just before the prepared action runs. */
  private registerFeatureTool<Input, Output>(feature: FeatureKey, tool: ToolDefinition<Input, Output>): void {
    this.tools.register<Input, Output>({
      ...tool,
      execute: async (input, context) => {
        if (!readFeatures(this.config)[feature].enabled) throw new Error("This feature is off in the Bakshi HUD.");
        return tool.execute(input, context);
      },
    });
  }

  /** Allowlisted ids the model may choose from. Labels and paths stay local. */
  private async toolCatalog(): Promise<BrainToolCatalog> {
    const allowlist = await loadComputerAllowlist(this.config.dataDir);
    const browserSites = await loadBrowserAllowlist(this.config.dataDir);
    const features = readFeatures(this.config);
    return {
      browserSites: browserSites.map((site) => site.id),
      ownBrowserEnabled: this.ownBrowser.enabled,
      desktop: process.platform === "win32",
      ownerTab: { connected: this.ownerTab.connected, recent: this.ownerTab.recent },
      ...(this.browserJob?.blocked ? { blockedJob: this.browserJob.blocked } : {}),
      studySubjects: this.studyFiles.subjects,
      loginSites: browserSites.filter((site) => site.login).map(({ id, label }) => ({ id, label })),
      ownBrowserSites: browserSites.map((site) => `${site.label} (${site.domains[0]})`),
      apps: allowlist.apps.map((app) => app.id),
      projectApps: allowlist.apps.filter((app) => app.acceptsProjectPath).map((app) => app.id),
      projects: allowlist.projects.map((project) => ({ id: project.id, commands: Object.keys(project.commands).sort() })),
      webSearch: Boolean(this.config.web?.braveSearchApiKey),
      patchToolsEnabled: this.config.patchToolsEnabled === true,
      screenShare: features.screenShare.enabled,
      windowRead: features.windowRead.enabled,
      uiAction: features.uiAction.enabled,
      clipboardRead: features.clipboardRead.enabled,
    };
  }

  /** Reachability and credential check for every configured model endpoint. Sends no user text. */
  async brainHealth(): Promise<ProviderHealth[]> {
    return this.providerStack ? this.providerStack.healthCheckAll() : [];
  }

  /** Operational snapshot for the HUD and the doctor command. Contains no message text or keys. */
  async diagnostics() {
    return {
      version: bakshiVersion(),
      brain: this.brainStatus(),
      providerKeyPresent: Boolean(this.config.brain?.apiKey?.trim()),
      metrics: this.metrics.summary(),
      recentTurns: this.metrics.recent(10),
      latestTurn: this.metrics.latest(),
      voice: await readVoiceStatus(this.config.dataDir),
      studyMode: this.studyMode.view(),
      memory: {
        journalEnabled: this.journalEnabled,
        retentionDays: this.config.memory?.journalRetentionDays ?? 30,
      },
      agent: this.config.agent ?? { maxToolSteps: 4, toolTimeoutMs: 30_000 },
      debug: this.config.debug === true,
      warnings: this.config.warnings ?? [],
    };
  }

  private async recordTurn(
    request: RuntimeRequest,
    response: RuntimeResponse,
    source: "text" | "voice",
    timing: { startedAt: number; firstTextAt?: number; streamed: boolean },
    clipboardReply = false,
    ownTab = false,
  ): Promise<void> {
    const route = response.status === "ok" ? response.output.skill
      : response.status === "confirmation_required" ? response.route.target.id
      : "none";
    const tools = this.tools.takeTrace(response.requestId);
    const served = route === "conversation" ? this.providerStack?.lastServed() : null;
    const metric: TurnMetric = {
      requestId: response.requestId,
      at: new Date().toISOString(),
      source,
      route,
      status: response.status,
      totalMs: Math.round(performance.now() - timing.startedAt),
      ...(timing.firstTextAt !== undefined ? { firstTokenMs: Math.round(timing.firstTextAt - timing.startedAt) } : {}),
      streamed: timing.streamed,
      ...(served ? { provider: served.provider, model: served.model } : {}),
      tools,
    };
    this.metrics.record(metric);
    this.logger.log("info", "turn.completed", {
      requestId: metric.requestId,
      source,
      route,
      status: metric.status,
      totalMs: metric.totalMs,
      // Named "firstText" because log fields containing "token" are redacted.
      ...(metric.firstTokenMs !== undefined ? { firstTextMs: metric.firstTokenMs } : {}),
      streamed: metric.streamed,
      ...(served ? { provider: served.provider, model: served.model } : {}),
      tools: tools.map((tool) => `${tool.tool}:${tool.ok ? "ok" : "failed"}`),
    });

    // A turn waiting on approval has not happened yet; its confirmed leg is recorded instead.
    if (clipboardReply || response.status === "confirmation_required" || !request.message.trim()) return;
    // Awaited so "remember what we changed" right after a turn always sees that turn.
    if (!this.journalEnabled || PRIVATE_TURN.test(request.message)) return;

    // Dictation / Vault commands carry private text; never copy their bodies into the journal.
    // A step in the owner's own tab names people, so it is noted only as that.
    if (route === "dictation" || route === "vault" || route === "together" || ownTab) {
      await this.journal.append({
        source, route, status: response.status, request: ownTab ? "[own browser tab]" : `[${route}]`, outcome: "",
        tools: tools.filter((tool) => tool.ok).map((tool) => tool.tool),
      }).catch(() => undefined);
      return;
    }

    if (SENSITIVE_TEXT.test(request.message) || SENSITIVE_TEXT.test(response.human)) {
      await this.journal.append({
        source, route, status: response.status, request: `[${route}:redacted]`, outcome: "",
        tools: tools.filter((tool) => tool.ok).map((tool) => tool.tool),
      }).catch(() => undefined);
      return;
    }

    const receipts = tools.flatMap(({ projectCommand: run }) => run
      ? [`Project ${run.project}: ${run.command} — ${run.timedOut ? "timed out" : run.exitCode === null ? "no exit code" : "exit " + run.exitCode}`]
      : []);
    // Default: short scrubbed topic summaries so recall works. Full excerpts need BAKSHI_MEMORY_JOURNAL_CONTENT=on.
    const full = this.config.memory?.journalContent === true && route === "conversation" && !tools.length;
    await this.journal.append({
      source,
      route,
      status: response.status,
      request: receipts.length
        ? receipts.join("; ")
        : clipJournalText(request.message, full ? 800 : 160),
      outcome: receipts.length ? "" : clipJournalText(response.human, full ? 800 : 200),
      tools: tools.filter((tool) => tool.ok).map((tool) => tool.tool),
    }).catch(() => undefined);
  }

  private buildProviderStack(model: string | null): BrainProviderStack | undefined {
    return createBrainProviderStack(configWithBrainChoice(this.config, model), {
      logger: this.logger,
      ...(this.fetcher ? { fetcher: this.fetcher } : {}),
    });
  }

  /** The OpenRouter model picked in the HUD, or null for the .env.local brain. */
  brainChoice(): string | null {
    return this.chosenModel;
  }

  /**
   * Switch the main brain from the next turn on, and remember it. The caller has
   * already checked that `model` is on OpenRouter's list; null is the default.
   */
  setBrainChoice(model: string | null): void {
    if (!this.switchable) throw new Error("This brain cannot be switched.");
    if (model !== null && !this.config.openRouterApiKey) throw new Error("OPENROUTER_API_KEY is not set.");
    const stack = this.buildProviderStack(model);
    if (!stack) throw new Error("That brain is not available.");
    writeBrainChoice(brainChoicePath(this.config.dataDir), model);
    this.providerStack = stack;
    this.switchable.current = stack.provider;
    this.chosenModel = model;
    this.logger.log("info", "brain.choice_changed", { provider: model ? "openrouter" : this.config.brain?.provider ?? "disabled", model: model ?? this.config.brain?.model ?? null });
  }

  brainStatus() {
    const stack = this.providerStack?.describe();
    return {
      configured: Boolean(this.brain),
      provider: stack?.primary.provider ?? this.config.brain?.provider ?? "disabled",
      model: stack?.primary.model ?? this.config.brain?.model ?? null,
      fallback: stack?.fallback ?? null,
      tiers: stack?.tiers ?? [],
      capabilities: [
        "conversation",
        "writing",
        "translation",
        "message_drafts",
        "approved_vault_context",
        "approved_bakshi_workspace_outline",
        "allowlisted_app_launch",
        "media_search_play",
        "allowlisted_window_focus",
        "android_adb_actions_unlocked_only",
        "companion_profile",
        "personal_teacher",
        "study_coach_agreements",
        "activity_journal_recall",
        "allowlisted_project_status",
        "allowlisted_project_commands",
        ...(this.config.screenShare ? ["approved_one_shot_screenshot"] : []),
      ],
      connectedServices: [
        ...(this.config.github.repositories.length ? ["github_public_read"] : []),
        ...(this.config.web?.braveSearchApiKey ? ["brave_web_search"] : []),
      ],
    };
  }

  clearConversation(sessionId = "local"): boolean {
    if (!this.conversation.clear(sessionId)) return false;
    if (sessionId === "local") { this.pcJob?.stop(); this.pcPlans.stop(); }
    this.brain?.clear(sessionId);
    return true;
  }

  async execute(request: RuntimeRequest): Promise<RuntimeResponse> {
    const sessionId = request.sessionId ?? "local";
    const source = request.source ?? "text";
    if (!this.conversation.begin(sessionId)) {
      return { status: "error", requestId: randomUUID(), human: "Bakshi is already working on this conversation. Try again when it finishes." };
    }
    const startedAt = performance.now();
    try {
      this.noteInterruptedReply(sessionId, request, source);
      if (!request.confirmationId) {
        this.conversation.pending(sessionId);
        this.brain?.clear(sessionId);
        this.conversation.add(sessionId, "user", request.message, source);
      }
      const response = await this.executeRequest(request);
      await this.finalizeSession(sessionId, request, response, source, { startedAt, streamed: false });
      return response;
    } finally { this.conversation.finish(sessionId); }
  }

  /**
   * NDJSON-friendly stream for voice: delta text chunks, then a final done/error/
   * confirmation frame. Local skills emit a single done frame without deltas.
   */
  async *executeStream(request: RuntimeRequest): AsyncIterable<
    | { type: "delta"; text: string }
    | ReplyNews
    | { type: "done"; response: RuntimeResponse }
    | { type: "error"; response: RuntimeResponse }
  > {
    const sessionId = request.sessionId ?? "local";
    const source = request.source ?? "text";
    let free = this.conversation.begin(sessionId);
    // The user spoke on while the last question was being answered: that answer is dropped, but still finishing.
    for (let waited = 0; !free && source === "voice" && typeof request.interruptedReply === "string" && waited < 10_000; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      free = this.conversation.begin(sessionId);
    }
    if (!free) {
      yield {
        type: "error",
        response: { status: "error", requestId: randomUUID(), human: "Bakshi is already working on this conversation. Try again when it finishes." },
      };
      return;
    }
    const startedAt = performance.now();
    let firstTextAt: number | undefined;
    try {
      this.noteInterruptedReply(sessionId, request, source);
      if (!request.confirmationId) {
        this.conversation.pending(sessionId);
        this.brain?.clear(sessionId);
        this.conversation.add(sessionId, "user", request.message, source);
      }
      const message = request.message.trim();
      if (!message) {
        yield { type: "error", response: { status: "error", requestId: randomUUID(), human: "Enter a request for Bakshi." } };
        return;
      }
      const route = this.routeOf(message, !!request.confirmationId);
      const canStreamConversation = !route
        && !request.confirmationId
        && !/^(?:dictate|write this down|type this)(?:\s*[:,-]\s*|\s+)/i.test(message)
        && !!this.brain;
      if (!canStreamConversation) {
        const response = await this.executeRequest(request);
        await this.finalizeSession(sessionId, request, response, source, { startedAt, streamed: false });
        yield response.status === "error" ? { type: "error", response } : { type: "done", response };
        return;
      }
      const requestId = randomUUID();
      const away = this.together.dayOff(message);
      if (away) {
        const response: RuntimeResponse = {
          status: "ok", requestId, route: BETWEEN_US, human: away,
          output: { skill: "together", timestamp: new Date().toISOString(), summary: away, sections: [], data: { cloudUsed: false }, warnings: [] },
        };
        await this.finalizeSession(sessionId, request, response, source, { startedAt, streamed: false });
        yield { type: "done", response };
        return;
      }
      const conversationRoute: RouteDecision = { target: { type: "workflow", id: "conversation" }, score: 0, matchedPhrase: "conversation" };
      const pieces: string[] = [];
      try {
        await this.applyCompanionGuidance();
        for await (const part of this.brain!.replyStream(
          sessionId,
          [...this.conversation.history(sessionId), { role: "user", content: request.message }],
          { requestId, message: request.message, confirmationId: request.confirmationId, rememberPermission: request.rememberPermission },
          source,
        )) {
          if (typeof part !== "string") {
            if (part.type === "draft") firstTextAt ??= performance.now();
            yield part;
            continue;
          }
          firstTextAt ??= performance.now();
          pieces.push(part);
          yield { type: "delta", text: part };
        }
        const said = pieces.join("").trim();
        if (!said) throw new Error("Conversation returned no text.");
        // One question is enough: nothing is added under an answer that ends with one.
        const more = this.together.after(message, this.brain!.occupied || said.endsWith("?"));
        if (more) yield { type: "delta", text: `\n\n${more}` };
        const text = [said, more].filter(Boolean).join("\n\n");
        const response: RuntimeResponse = {
          status: "ok", requestId, route: conversationRoute, human: text,
          output: { skill: "conversation", timestamp: new Date().toISOString(), summary: text, sections: [], data: { draftOnly: true, streamed: true }, warnings: [] },
        };
        await this.finalizeSession(sessionId, request, response, source, { startedAt, firstTextAt, streamed: true });
        yield { type: "done", response };
      } catch (error) {
        if (error instanceof PermissionRequiredError) {
          const response: RuntimeResponse = { status: "confirmation_required", requestId, route: conversationRoute, confirmation: error.challenge };
          await this.finalizeSession(sessionId, request, response, source, { startedAt, firstTextAt, streamed: true });
          yield { type: "done", response };
          return;
        }
        const code = error instanceof ModelProviderError ? error.code : error instanceof PermissionConfirmationError ? "approval_missing" : "conversation_failed";
        const delivered = pieces.join("").trim();
        if (delivered) {
          // The stream broke after text was shown and spoken (a long answer hit the provider
          // timeout): keep what was delivered instead of replacing it with a failure.
          this.logger.log("warn", "brain.partial", { requestId, code, chars: delivered.length });
          const response: RuntimeResponse = {
            status: "ok", requestId, route: conversationRoute, human: delivered,
            output: { skill: "conversation", timestamp: new Date().toISOString(), summary: delivered, sections: [], data: { draftOnly: true, streamed: true, partial: true }, warnings: [] },
          };
          await this.finalizeSession(sessionId, request, response, source, { startedAt, firstTextAt, streamed: true });
          yield { type: "done", response };
          return;
        }
        this.logger.log("error", "brain.failed", { requestId, code, reason: safeToolError(error) });
        const response: RuntimeResponse = { status: "error", requestId, human: this.failure(code) };
        await this.finalizeSession(sessionId, request, response, source, { startedAt, firstTextAt, streamed: true });
        yield { type: "error", response };
      }
    } finally { this.conversation.finish(sessionId); }
  }

  /** What answers this: something kept between them first, then a local command; null is a talk with the model. */
  private routeOf(message: string, approved: boolean): RouteDecision | null {
    const command = withoutPoliteLead(message);
    // An approved action comes back with its old words; those are not the letter he waits for.
    if (!approved && this.together.wants(command)) return BETWEEN_US;
    const authoring = /^(?:draft|translate|rewrite|rephrase|explain|compose|reply|write (?:an? |the |some |code|me ))/i.test(message);
    // "What should I do next on my path?" is not about today's plan.
    return authoring || LESSON_RULE.test(command) || /\bmy (?:learning |career )?path\b/i.test(command) ? null : this.router.route(command);
  }

  /** A voice request after a barge-in: the last reply is kept only as far as it was heard. */
  private noteInterruptedReply(sessionId: string, request: RuntimeRequest, source: "text" | "voice"): void {
    if (source !== "voice" || typeof request.interruptedReply !== "string") return;
    if (this.conversation.markInterrupted(sessionId, request.interruptedReply)) {
      this.logger.log("info", "voice.reply_interrupted", { heardChars: request.interruptedReply.length });
    }
  }

  private async finalizeSession(
    sessionId: string,
    request: RuntimeRequest,
    response: RuntimeResponse,
    source: "text" | "voice",
    timing: { startedAt: number; firstTextAt?: number; streamed: boolean },
  ): Promise<void> {
    const pending = request.confirmationId ? this.conversation.snapshot(sessionId).pending : null;
    const clipboardReply = pending?.toolName === "computer.clipboard.read" && pending.id === request.confirmationId;
    const ownTab = this.brain?.takeTabTurn(response.requestId);
    await this.recordTurn(request, response, source, timing, clipboardReply, ownTab !== undefined);
    if (response.status === "confirmation_required") {
      this.conversation.pending(sessionId, { message: request.message, challenge: response.confirmation });
      return;
    }
    this.conversation.pending(sessionId);
    if (clipboardReply) {
      // Even a model that repeats the clipboard verbatim cannot save or reshare it.
      this.conversation.showTemporaryReply(sessionId, response.human, source, request.confirmationId);
      return;
    }
    const cloud = response.status === "ok" && ownTab !== "private" && (
      response.output.skill === "conversation" ||
      (response.output.skill === "teacher" && typeof response.output.data === "object" && response.output.data !== null && "cloudUsed" in response.output.data && response.output.data.cloudUsed === true)
    );
    if (cloud) this.conversation.approveForCloud(sessionId, request.message);
    // An approved answer can hold a file or a page: his notebook only gets what the owner said.
    if (cloud && !ownTab && response.output.skill === "conversation") this.heart?.heard(request.message, request.confirmationId ? "" : response.human);
    this.conversation.add(sessionId, "assistant", response.human, source, cloud, request.confirmationId);
  }

  private async executeRequest(request: RuntimeRequest): Promise<RuntimeResponse> {
    const requestId = randomUUID();
    const message = request.message.trim();
    if (!message) return { status: "error", requestId, human: "Enter a request for Bakshi." };

    // Dictation is an exact local text operation, never a cloud-model request.
    const dictated = message.match(/^(?:dictate|write this down|type this)(?:\s*[:,-]\s*|\s+)([\s\S]+)$/i);
    if (dictated) {
      const text = dictated[1].trim();
      return {
        status: "ok", requestId,
        route: { target: { type: "workflow", id: "dictation" }, score: 100, matchedPhrase: "dictate" },
        human: text,
        output: { skill: "dictation", timestamp: new Date().toISOString(), summary: text, sections: [], data: { text, cloudUsed: false, saved: false }, warnings: [] },
      };
    }
    const command = withoutPoliteLead(message);
    const route = this.routeOf(message, !!request.confirmationId);
    if (!route) {
      return this.executeConversation(request, requestId);
    }
    if (command !== message) request = { ...request, message: command };

    this.logger.log("info", "route.selected", {
      requestId,
      targetType: route.target.type,
      target: route.target.id,
      score: route.score,
    });
    const now = new Date();
    try {
      const output =
        route.target.type === "workflow" && route.target.id === "morning"
          ? await this.executeMorning(request, requestId, now)
          : await this.executeSkill(route.target.id, request, requestId, now, new Map());
      const warningText = output.warnings.length
        ? `\n\nConfiguration notes\n${output.warnings.map((warning) => `- ${warning}`).join("\n")}`
        : "";
      return {
        status: "ok",
        requestId,
        route,
        human: `${renderSections(output.summary, output.sections)}${warningText}`,
        output,
      };
    } catch (error) {
      if (error instanceof PermissionRequiredError) {
        return {
          status: "confirmation_required",
          requestId,
          route,
          confirmation: error.challenge,
        };
      }
      this.logger.log("error", "request.failed", {
        requestId,
        target: route.target.id,
        error: error instanceof Error ? error.message : "Unknown runtime failure",
      });
      return {
        status: "error",
        requestId,
        human: "Something went wrong and I could not finish that. Ask me again in a moment.",
      };
    }
  }

  cancelConfirmation(sessionId = "local"): boolean {
    if (this.conversation.snapshot(sessionId).busy) return false;
    this.conversation.pending(sessionId);
    this.brain?.clear(sessionId);
    return true;
  }

  private brainKeyName(): string {
    return apiKeyVariable(this.chosenModel ? "openrouter" : this.config.brain?.provider ?? "gemini") ?? "the model endpoint settings";
  }

  /** User-facing wording for a model failure after the whole fallback chain was tried. */
  private failure(code: string): string {
    return brainFailureMessage(code, this.chosenModel ? "openrouter" : this.config.brain?.provider, this.brainKeyName());
  }

  private async applyCompanionGuidance(): Promise<void> {
    if (!this.brain) return;
    try {
      const profile = await loadCompanionProfile(this.vault);
      this.brain.setCompanionGuidance(formatCompanionGuidance(profile));
    } catch {
      this.brain.setCompanionGuidance("");
    }
  }

  private async executeConversation(request: RuntimeRequest, requestId: string): Promise<RuntimeResponse> {
    if (!this.brain) {
      const provider = this.config.brain?.provider;
      if (provider && provider !== "disabled" && provider !== "local" && !this.config.brain?.apiKey?.trim()) {
        return {
          status: "unsupported",
          requestId,
          human: `I need a key before I can answer. Put ${this.brainKeyName()} in the file .env.local, then restart me. Step 3 in docs/SETUP.md shows how.`,
        };
      }
      return { status: "unsupported", requestId, human: `No AI is set up yet, so I cannot answer questions. Put ${this.brainKeyName()} in the file .env.local, then restart me. Your tasks and notes still work.` };
    }
    const route: RouteDecision = { target: { type: "workflow", id: "conversation" }, score: 0, matchedPhrase: "conversation" };
    const sessionId = request.sessionId ?? "local";
    const startedAt = performance.now();
    this.logger.log("info", "brain.started", { requestId, provider: this.config.brain?.provider ?? "injected" });
    try {
      await this.applyCompanionGuidance();
      const text = await this.brain.reply(sessionId, [
        ...this.conversation.history(sessionId),
        { role: "user", content: request.message },
      ], { requestId, message: request.message, confirmationId: request.confirmationId, rememberPermission: request.rememberPermission }, request.source ?? "text");
      this.logger.log("info", "brain.completed", { requestId, durationMs: Math.round(performance.now() - startedAt) });
      return {
        status: "ok", requestId, route, human: text,
        output: { skill: "conversation", timestamp: new Date().toISOString(), summary: text, sections: [], data: { draftOnly: true }, warnings: [] },
      };
    } catch (error) {
      if (error instanceof PermissionRequiredError) return { status: "confirmation_required", requestId, route, confirmation: error.challenge };
      if (error instanceof BrainChangedError) return { status: "error", requestId, human: error.message };
      const code = error instanceof ModelProviderError ? error.code : error instanceof PermissionConfirmationError ? "approval_missing" : "conversation_failed";
      this.logger.log("error", "brain.failed", { requestId, code, reason: safeToolError(error) });
      return { status: "error", requestId, human: this.failure(code) };
    }
  }
}

function publishWriteChallenge(challenge: PermissionChallenge): void {
  try {
    getInteractionStateProjector().apply({
      name: "permission.write_required",
      timestamp: Date.now(),
      payload: {
        challenge_id: challenge.id,
        tool_name: challenge.toolName,
        scope: challenge.scope,
        risk: challenge.risk,
      },
    });
  } catch {
    // Display notification is best-effort.
  }

  // Native MessageBox is the authenticated UI click (process holds the launcher token).
  // Reversible writes may also be approved by verified voice ("yes, do it") via the token API.
  void promptNativeWriteApproval(challenge)
    .then(async (approved) => {
      const runtime = getBakshiRuntime();
      const result = await runtime.permissions.decideWrite({
        challengeId: challenge.id,
        approve: approved,
        method: "authenticated_ui",
      });
      try {
        getInteractionStateProjector().apply({
          name: "permission.write_resolved",
          timestamp: Date.now(),
          payload: {
            challenge_id: result.challenge.id,
            tool_name: result.challenge.toolName,
            scope: result.challenge.scope,
            risk: result.challenge.risk,
            approved: result.stamped,
          },
        });
      } catch {
        // Best-effort HUD update.
      }
    })
    .catch(() => {
      // User closed the prompt or the host cannot show UI; leave challenge pending until TTL.
    });
}

function createDefaultPermissionService(dataDir: string, actionLog: AppendOnlyActionLog): PermissionService {
  return new PermissionService(new JsonFilePermissionGrantStore(dataDir), 5 * 60 * 1000, {
    enableTrustedWrites: true,
    actionLog,
    onWriteChallenge: publishWriteChallenge,
  });
}

const shared = globalThis as typeof globalThis & { __bakshiRuntime?: BakshiRuntime };

export function stopPcPlanFromVoice(spokenAt: number): boolean {
  const runtime = shared.__bakshiRuntime;
  const job = runtime?.pcJob?.stop(undefined, spokenAt) ?? false;
  return (runtime?.pcPlans.stop(undefined, spokenAt) ?? false) || job;
}

export function getBakshiRuntime(): BakshiRuntime {
  // Share voice/text working memory across route bundles and development reloads.
  shared.__bakshiRuntime ??= new BakshiRuntime();
  return shared.__bakshiRuntime;
}
