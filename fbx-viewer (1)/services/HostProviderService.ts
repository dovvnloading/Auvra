import { getHostTransport } from '../host/bootstrap';
import { projectService } from '../utils/projectService';
import { frontendDiagnostics } from '../diagnostics/runtime';

const QUIET_PROVIDER_METHODS = new Set([
  'provider.list', 'provider.getStatus', 'provider.listModels', 'provider.health',
  'inference.get', 'inference.list',
]);

/**
 * Stage 4 deliberately talks to the native host through a tiny structural
 * seam. Generated protocol types are allowed to grow independently; the UI
 * only knows that requests are versioned envelopes and that responses contain
 * an `ok` bit. Provider credentials and provider payloads never cross this
 * module into browser storage.
 */
export type ProviderRoute = 'cloud' | 'local';
export type ProviderCapability = 'media.generate' | 'media.edit' | 'media.maps' | 'media.mesh' | 'media.material' | 'media.sky' | 'media.decal' | 'media.render' | 'text' | 'code' | 'commands';
export type CredentialStatus = 'configured' | 'memoryOnly' | 'absent' | 'notRequired' | 'unavailable';

export interface ProviderSettings {
  enabled: boolean;
  routes: Array<{ capability: ProviderCapability; modelId: string }>;
  fallbackPolicy: 'none';
  requireCostConfirmation: boolean;
  budgets: { perJobMicroUsd: number; dailyMicroUsd: number; monthlyMicroUsd: number };
  endpoint?: string;
}

export interface ProviderSettingsResult extends Omit<ProviderSettings, 'endpoint'> { endpointConfigured?: boolean; }

export interface ProviderDescriptor {
  id: string;
  name: string;
  route: ProviderRoute;
  capabilities: ProviderCapability[];
  configured?: boolean;
  credentialStatus?: CredentialStatus;
  requiresCredential?: boolean;
  settingsRevision?: number;
  settings?: ProviderSettingsResult;
  pricing?: { unit?: string; estimate?: number | null; currency?: string };
  [key: string]: unknown;
}

export interface ProviderModel {
  id: string;
  name?: string;
  providerId?: string;
  capabilities?: ProviderCapability[];
  route?: ProviderRoute;
  category?: string;
  description?: string;
  /** What one `priceUnit` costs. For a language model, its input per 1M tokens, with its output apart. */
  priceMicroUsd?: number;
  priceUnit?: string;
  outputPriceMicroUsd?: number;
  [key: string]: unknown;
}

export interface ProviderHealth {
  providerId: string;
  status: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  latencyMs?: number;
  message?: string;
  [key: string]: unknown;
}

/** A caller's explicitly reviewed route; never an override of host-backed Settings. */
export interface ExpectedProviderRoute {
  providerId: string;
  modelId: string;
}

export interface InferenceJob {
  jobId: string;
  status: 'queued' | 'submitting' | 'running' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'recovering' | 'unknown';
  progress?: number;
  providerId?: string;
  modelId?: string;
  route?: ProviderRoute;
  capability?: string;
  result?: unknown;
  error?: { code?: string; message?: string; retryable?: boolean };
  [key: string]: unknown;
}

/** Optional ownership fence for an inference initiated by a particular editor session. */
export interface InferenceScope {
  projectId: string;
  isCurrent: () => boolean;
}

export interface MediaPreview {
  assetId?: string;
  previewAssetId?: string;
  mime?: string;
  size?: number;
  dimensions?: { width: number; height: number };
  provenance?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CommandProposal {
  proposalId: string;
  summary?: string;
  diff?: unknown;
  commands?: unknown[];
  revision?: number;
  [key: string]: unknown;
}

type HostResponse = {
  ok?: boolean;
  result?: unknown;
  error?: { code?: string; message?: string; details?: unknown };
  revision?: number;
};

type HostBridge = {
  request(request: unknown): Promise<HostResponse>;
  subscribe?(listener: (event: unknown) => void): () => void;
  ready?: () => Promise<{ session?: string; revision?: number }>;
  session?: string | null;
  currentRevision?: number;
};

const safeResult = <T>(value: unknown): T => (value ?? {}) as T;

/** How long a job is waited for: images queue behind other people's. */
const JOB_POLL_MS = 500;
const JOB_WAIT_MS = 15 * 60 * 1000;

const FAILURE_MESSAGES: Record<string, string> = {
  provider_authentication: 'The provider rejected the key. Check it in Settings.',
  provider_authorization: 'The provider refused this: the key may not have access, or the account may be out of credit.',
  provider_rate_limited: 'The provider is limiting requests right now. Try again shortly.',
  provider_timeout: 'The provider took too long to answer.',
  provider_network: 'The provider could not be reached.',
  provider_invalid_response: 'The provider gave an answer that could not be used.',
  provider_not_found: 'The provider does not have this model any more.',
  provider_failed: 'The provider could not finish this.',
  'provider job failed': 'The provider could not finish this.',
  budget_exceeded: 'Paid cloud work requires explicit consent. Provider charges are not capped by Auvra.',
};

/** Says a failure in words: hosts report a code, or the provider's own sentence where it gave one. */
export const describeProviderFailure = (message: string | undefined): string | undefined => (message ? FAILURE_MESSAGES[message] ?? message : message);

export class HostProviderError extends Error {
  readonly code?: string;
  readonly retryable?: boolean;
  constructor(message: string, code?: string, retryable?: boolean) {
    super(message);
    this.name = 'HostProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class HostProviderService {
  private host: HostBridge | null;
  private session: string | null = null;
  private revision = 0;
  private projectRevision = projectService.getStatus().revision;
  private sequence = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly progressListeners = new Set<(job: InferenceJob) => void>();
  private readonly providerEventListeners = new Set<(event: { event: string; payload: unknown }) => void>();
  private readonly providerRoutes = new Map<string, ProviderRoute>();
  private readonly modelLists = new Map<string, Promise<ProviderModel[]>>();
  private configuredModels: Partial<Record<ProviderCapability, { providerId: string; modelId: string; route: ProviderRoute }>> = {};
  private configurationHydrated = false;
  private configurationLoad: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(host?: HostBridge) {
    this.host = host ?? null;
    if (host?.subscribe) this.unsubscribe = host.subscribe((event) => this.handleEvent(event));
  }

  subscribe(listener: (job: InferenceJob) => void): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }
  subscribeProviderEvents(listener: (event: { event: string; payload: unknown }) => void): () => void {
    this.providerEventListeners.add(listener); return () => this.providerEventListeners.delete(listener);
  }

  async listProviders(): Promise<ProviderDescriptor[]> {
    const result = await this.call<unknown>('provider.list', {});
    const rows = Array.isArray(result) ? result : (result as { providers?: unknown[] })?.providers;
    if (!Array.isArray(rows)) return [];
    const normalized = rows.map(normalizeProvider);
    normalized.forEach((provider) => this.providerRoutes.set(provider.id, provider.route));
    return normalized;
  }

  async getProviderStatus(providerId: string): Promise<ProviderDescriptor> {
    if (!providerId) throw new HostProviderError('Choose a provider before requesting status.', 'provider_unavailable');
    const result = await this.call<unknown>('provider.getStatus', { providerId });
    const route = this.providerRoutes.get(providerId);
    return normalizeProvider(route ? { ...(result as Record<string, unknown>), route } : result);
  }

  /**
   * Opens the OS-native credential prompt. Secret text is intentionally not accepted.
   * `waiting` means the window is open: a `provider.status` event with a `key.` operation says how it ended.
   */
  async configureCredential(providerId: string, options: { remember?: boolean; memoryOnly?: boolean } = {}): Promise<{ waiting?: boolean }> {
    return this.call('provider.configureCredential', { providerId, storageMode: options.memoryOnly ? 'memoryOnly' : 'osVault' });
  }

  /** Opens a native window through `open`, and settles once it has closed: the host says how by a `provider.status` event with an operation under `prefix`. */
  private async untilWindowCloses(providerId: string, prefix: string, failed: readonly string[], fallback: string, open: () => Promise<{ waiting?: boolean }>): Promise<void> {
    let stop: () => void = () => undefined;
    const closed = new Promise<void>((resolve, reject) => {
      stop = this.subscribeProviderEvents(({ event, payload }) => {
        const said = (payload ?? {}) as { providerId?: string; operation?: string; message?: string };
        if (event !== 'provider.status' || said.providerId !== providerId || !said.operation?.startsWith(prefix)) return;
        if (failed.includes(said.operation)) reject(new Error(said.message ?? fallback));
        else resolve();
      });
    });
    closed.catch(() => undefined);
    try {
      const opened = await open();
      if (opened?.waiting) await closed;
    } finally { stop(); }
  }

  /** Asks for a key and settles once the window has closed, however long that takes. Closing it without a key is not a failure. */
  async addKey(providerId: string, options: { remember?: boolean; memoryOnly?: boolean } = {}): Promise<void> {
    await this.untilWindowCloses(providerId, 'key.', ['key.failed'], 'The key was not added.', () => this.configureCredential(providerId, options));
  }

  /** Asks where a local provider is kept and settles once the window has closed. A folder it is not in is a failure; closing the window is not. */
  async chooseFolder(providerId: string): Promise<void> {
    await this.untilWindowCloses(providerId, 'folder.', ['folder.refused', 'folder.failed'], 'That folder could not be used.', () => this.call('provider.chooseFolder', { providerId }));
  }

  async deleteCredential(providerId: string): Promise<unknown> {
    return this.call('provider.deleteCredential', { providerId });
  }

  async configure(providerId: string, options: ProviderSettings, expectedSettingsRevision = 0): Promise<unknown> {
    const route = this.providerRoutes.get(providerId);
    if (!route) throw new HostProviderError('Refresh the host provider registry before saving settings.', 'provider_unavailable');
    const result = await this.call('provider.configure', { providerId, expectedSettingsRevision, settings: options });
    this.clearConfiguration(providerId);
    if (!options.enabled) return result;
    options.routes.forEach(({ capability, modelId }) => {
      if (modelId && capability && route) {
        this.configuredModels[capability] = { providerId, modelId, route };
      }
    });
    return result;
  }

  /** A provider's models, read once until the host says something changed (prices coming in, say). */
  listModels(providerId: string, capability?: ProviderCapability): Promise<ProviderModel[]> {
    const key = `${providerId}\n${capability ?? ''}`;
    const known = this.modelLists.get(key);
    if (known) return known;
    const reading = this.readModels(providerId, capability);
    this.modelLists.set(key, reading);
    reading.catch(() => { if (this.modelLists.get(key) === reading) this.modelLists.delete(key); });
    return reading;
  }

  private async readModels(providerId: string, capability?: ProviderCapability): Promise<ProviderModel[]> {
    if (!providerId) throw new HostProviderError('Choose a provider before listing models.', 'provider_unavailable');
    const models: ProviderModel[] = [];
    let cursor = '';
    // A catalog runs to more than one message's worth; the bound only stops a host that never says it is finished.
    for (let page = 0; page < 64; page += 1) {
      const result = await this.call<unknown>('provider.listModels', {
        providerId, ...(capability ? { capability } : {}), ...(cursor ? { cursor } : {}),
      });
      const rows = Array.isArray(result) ? result : (result as { models?: unknown[] })?.models;
      if (Array.isArray(rows)) models.push(...rows.map(normalizeModel));
      const next = result as { hasMore?: unknown; cursor?: unknown };
      if (next?.hasMore !== true || typeof next.cursor !== 'string' || !next.cursor) break;
      cursor = next.cursor;
    }
    return models;
  }

  /** The route a capability is on now, reading the host's settings if they have not been read yet. */
  async loadConfiguredRoute(capability: ProviderCapability): Promise<{ providerId: string; modelId: string; route: ProviderRoute } | null> {
    await this.ensureConfiguredRoutes();
    return this.getConfiguredRoute(capability);
  }

  /** The route change in progress for each capability; a later one waits for it. */
  private readonly routeChanges = new Map<ProviderCapability, Promise<void>>();

  /**
   * Puts a capability on one model of one provider, enabling it. A capability goes to one provider at a time, so any
   * other that has it gives it up, and keeps its other routes. Changes for one capability run one after another, so a
   * quick second choice cannot overtake the first. Nothing changes when the provider is not there, and if the new
   * provider refuses its route, the routes taken off the others are put back, so the capability keeps the model it had.
   */
  async routeCapability(providerId: string, capability: ProviderCapability, modelId: string): Promise<void> {
    const before = this.routeChanges.get(capability) ?? Promise.resolve();
    const change = before.catch(() => undefined).then(() => this.changeRoute(providerId, capability, modelId));
    this.routeChanges.set(capability, change);
    try {
      await change;
    } finally {
      if (this.routeChanges.get(capability) === change) this.routeChanges.delete(capability);
    }
  }

  private async changeRoute(providerId: string, capability: ProviderCapability, modelId: string): Promise<void> {
    const providers = await this.listProviders();
    const statuses = await Promise.all(providers.map((provider) => this.getProviderStatus(provider.id)));
    const settingsOf = (status: ProviderDescriptor, routes: ProviderSettings['routes'], enabled: boolean): ProviderSettings => ({
      enabled,
      routes,
      fallbackPolicy: 'none',
      requireCostConfirmation: status.settings?.requireCostConfirmation ?? true,
      budgets: status.settings?.budgets ?? { perJobMicroUsd: 0, dailyMicroUsd: 0, monthlyMicroUsd: 0 },
    });
    const routesOf = (status: ProviderDescriptor) => (Array.isArray(status.settings?.routes) ? status.settings.routes : []);
    // Checked before anything changes.
    const target = statuses.find((status) => status.id === providerId);
    if (!target) throw new HostProviderError('The provider is not available.', 'provider_unavailable');
    const routes = [...routesOf(target).filter((route) => route.capability !== capability), { capability, modelId }];
    const movedOff: ProviderDescriptor[] = [];
    try {
      for (const status of statuses) {
        if (status.id === providerId || !status.settings?.enabled || !routesOf(status).some((route) => route.capability === capability)) continue;
        await this.configure(status.id, settingsOf(status, routesOf(status).filter((route) => route.capability !== capability), true), status.settingsRevision ?? 0);
        movedOff.push(status);
      }
      // Whatever else this provider routes stays on, as turning it on is what was asked.
      await this.configure(providerId, settingsOf(target, routes, true), target.settingsRevision ?? 0);
    } catch (error) {
      // Put the capability back where it was. Only the routes are restored, over the provider's settings as they
      // are now, so a change made to them meanwhile (budgets, confirmation) stays.
      const notRestored: string[] = [];
      for (const status of movedOff) {
        try {
          const now = await this.getProviderStatus(status.id);
          await this.configure(status.id, settingsOf(now, routesOf(status), true), now.settingsRevision ?? 0);
        } catch (restoreError) {
          frontendDiagnostics.failure('provider_route_restore_failed', restoreError);
          notRestored.push(providers.find((provider) => provider.id === status.id)?.name || status.id);
        }
        this.notifyProviderChanged(status.id);
      }
      if (notRestored.length) {
        const reason = error instanceof Error ? error.message : 'The model could not be chosen.';
        throw new HostProviderError(`${reason} The model used before could not be put back on ${notRestored.join(', ')}, so nothing is chosen now: pick a model again.`, error instanceof HostProviderError ? error.code : undefined);
      }
      throw error;
    }
    routes.forEach((route) => { this.configuredModels[route.capability] = { providerId, modelId: route.modelId, route: target.route }; });
    this.notifyProviderChanged(providerId);
  }

  /** Follows a job until it is finished, however long the queue. */
  async waitForJob(initial: InferenceJob, onProgress?: (job: InferenceJob) => void, waitMs = JOB_WAIT_MS, scope?: InferenceScope): Promise<InferenceJob> {
    let job = initial;
    const deadline = Date.now() + waitMs;
    for (;;) {
      this.assertInferenceScope(scope);
      onProgress?.(job);
      if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') return job;
      if (!job.jobId) throw new HostProviderError('The host did not return a job id.', 'invalid_job');
      if (Date.now() > deadline) throw new HostProviderError('The provider took too long. You can try again.', 'timeout', true);
      await new Promise<void>((resolve) => setTimeout(resolve, JOB_POLL_MS));
      this.assertInferenceScope(scope);
      job = await this.getInference(job.jobId, scope);
    }
  }

  async health(providerId: string): Promise<ProviderHealth> {
    if (!providerId) throw new HostProviderError('Choose a provider before checking health.', 'provider_unavailable');
    const result = await this.call<unknown>('provider.health', { providerId });
    return normalizeHealth(result);
  }

  async submitInference(payload: Record<string, unknown>, scope?: InferenceScope, expectedRoute?: ExpectedProviderRoute): Promise<InferenceJob> {
    const capability = payload.capability as ProviderCapability;
    this.assertInferenceScope(scope);
    await this.ensureConfiguredRoutes();
    this.assertInferenceScope(scope);
    const assertReviewedRoute = () => {
      const current = this.configuredModels[capability];
      if (expectedRoute && (current?.providerId !== expectedRoute.providerId || current.modelId !== expectedRoute.modelId)) {
        throw new HostProviderError('The provider or model changed. Review the selected route before trying again.', 'provider_route_changed');
      }
    };
    assertReviewedRoute();
    const configured = this.configuredModels[capability];
    if (!configured) throw new HostProviderError('Configure a provider and model for this capability in Settings first.', 'provider_not_configured');
    if (configured.route === 'cloud' && payload.consent !== 'explicit') throw new HostProviderError('Explicit cost consent is required before submitting cloud work.');
    // Route and model are always sourced from host-backed Settings state. A
    // component cannot silently select a browser-only provider or fallback.
    const effective = { ...payload, providerId: configured.providerId, modelId: configured.modelId, route: configured.route };
    return normalizeJob(await this.call('inference.submit', this.withProjectRevision(effective), (scope || expectedRoute) ? () => {
      this.assertInferenceScope(scope);
      // The provider call may have waited behind other queued host operations.
      assertReviewedRoute();
    } : undefined));
  }

  async getInference(jobId: string, scope?: InferenceScope): Promise<InferenceJob> {
    this.assertInferenceScope(scope);
    return normalizeJob(await this.call('inference.get', scope ? { jobId, projectId: scope.projectId } : this.withProjectId({ jobId }), scope && (() => this.assertInferenceScope(scope))));
  }

  async listInference(payload: Record<string, unknown> = {}): Promise<InferenceJob[]> {
    const result = await this.call<unknown>('inference.list', this.withProjectId(payload));
    const rows = Array.isArray(result) ? result : (result as { jobs?: unknown[] })?.jobs;
    return Array.isArray(rows) ? rows.map(normalizeJob) :
      [];
  }

  async cancelInference(jobId: string, projectId?: string): Promise<InferenceJob> {
    // A late acknowledgement may belong to an editor that has already closed.
    // Never substitute the newly opened project's identity for its job owner.
    return normalizeJob(await this.call('inference.cancel', projectId ? { jobId, projectId } : this.withProjectId({ jobId })));
  }

  async retryInference(jobId: string): Promise<InferenceJob> {
    // 'same-route' is the protocol's explicit retry action; it never
    // provides a cost ceiling or permission to silently retry.
    return normalizeJob(await this.call('inference.retry', this.withProjectRevision({ jobId, consent: 'same-route' })));
  }

  async discardMedia(assetId: string, jobId: string): Promise<unknown> {
    const status = projectService.getStatus();
    return this.call('media.discard', { projectId: status.projectId, jobId, previewAssetId: assetId });
  }
  async commitMedia(payload: Record<string, unknown>): Promise<MediaPreview> { return safeResult(await this.call('media.commit', this.withProjectRevision(payload))); }

  async previewCommand(payload: Record<string, unknown>): Promise<CommandProposal> {
    return safeResult(await this.call('command.preview', this.withProjectRevision(payload)));
  }
  async approveCommand(payload: Record<string, unknown>): Promise<unknown> { return this.call('command.approve', this.withProjectRevision(payload)); }
  async undoCommand(payload: Record<string, unknown>): Promise<unknown> { return this.call('command.undo', this.withProjectRevision(payload)); }

  private notifyProviderChanged(providerId: string): void {
    this.providerEventListeners.forEach((listener) => listener({ event: 'provider.status', payload: { providerId } }));
  }

  dispose(): void { this.unsubscribe?.(); this.unsubscribe = null; this.modelLists.clear(); this.progressListeners.clear(); this.providerEventListeners.clear(); this.providerRoutes.clear(); this.configuredModels = {}; this.configurationHydrated = false; this.configurationLoad = null; }

  getConfiguredRoute(capability: ProviderCapability): { providerId: string; modelId: string; route: ProviderRoute } | null { return this.configuredModels[capability] || null; }
  hydrateConfiguration(providerId: string, route: ProviderRoute, settings?: ProviderSettingsResult | Record<string, unknown>): void {
    this.clearConfiguration(providerId);
    if (settings?.enabled === false) return;
    const routes = Array.isArray(settings?.routes) ? settings.routes as Array<{ capability?: string; modelId?: string }> : [];
    routes.forEach(({ capability, modelId }) => { if (capability && modelId && ['text', 'code', 'commands', 'media.generate', 'media.edit', 'media.maps', 'media.mesh', 'media.material', 'media.sky', 'media.decal', 'media.render'].includes(capability)) this.configuredModels[capability as ProviderCapability] = { providerId, modelId, route }; });
  }
  clearConfiguration(providerId: string): void { Object.keys(this.configuredModels).forEach((capability) => { if (this.configuredModels[capability as ProviderCapability]?.providerId === providerId) delete this.configuredModels[capability as ProviderCapability]; }); }

  private async ensureConfiguredRoutes(): Promise<void> {
    if (this.configurationHydrated) return;
    if (!this.configurationLoad) {
      this.configurationLoad = (async () => {
        const providers = await this.listProviders();
        const statuses = await Promise.all(providers.map((provider) => this.getProviderStatus(provider.id)));
        statuses.forEach((status) => this.hydrateConfiguration(status.id, status.route, status.settings));
        this.configurationHydrated = true;
      })().finally(() => { this.configurationLoad = null; });
    }
    await this.configurationLoad;
  }

  private async ensureSession(host: HostBridge): Promise<void> {
    if (this.session) return;
    if (host.ready) {
      const envelope = await host.ready();
      if (envelope?.session) {
        this.session = envelope.session;
        this.revision = envelope.revision ?? this.revision;
        return;
      }
    }
    this.session = host.session ?? null;
    this.revision = host.currentRevision ?? this.revision;
    if (!this.session) throw new HostProviderError('The native provider host is not ready', 'host_not_ready', true);
  }

  private async getHost(): Promise<HostBridge> {
    if (!this.host) {
      this.host = getHostTransport() as unknown as HostBridge;
      if (this.host.subscribe) this.unsubscribe = this.host.subscribe((event) => this.handleEvent(event));
    }
    await this.ensureSession(this.host);
    return this.host;
  }

  private assertInferenceScope(scope?: InferenceScope): void {
    if (scope && (!scope.isCurrent() || projectService.getStatus().projectId !== scope.projectId)) {
      throw new HostProviderError('The inference request no longer belongs to the active editor.', 'cancelled');
    }
  }

  private call<T = unknown>(method: string, payload: Record<string, unknown>, beforeDispatch?: () => void): Promise<T> {
    const span = frontendDiagnostics.startSpan('provider', method, {
      category: 'service', detailedOnly: QUIET_PROVIDER_METHODS.has(method),
    });
    span.phase('queued', { method });
    const run = async (): Promise<T> => {
      span.phase('executing', { method });
      const host = await this.getHost();
      beforeDispatch?.();
      const wireRevision = typeof host.currentRevision === 'number' ? host.currentRevision : this.revision;
      this.revision = wireRevision;
      const response = await frontendDiagnostics.withContext(span.context, () => host.request({
        protocol: 'auvra.host/1', type: 'request',
        id: `${span.context.traceId}.req-${++this.sequence}`,
        session: this.session, revision: wireRevision, method, payload,
      }));
      if (typeof response.revision === 'number') this.revision = response.revision;
      const responseResult = response.result && typeof response.result === 'object' ? response.result as Record<string, unknown> : {};
      if (typeof responseResult.projectRevision === 'number') {
        this.projectRevision = responseResult.projectRevision;
        // The host changed the project itself (a committed texture, an approved HUD change), and the next request goes by what the project service knows.
        if (projectService.getStatus().revision !== responseResult.projectRevision) await projectService.refreshStatus().catch(() => undefined);
      }
      if (!response.ok) throw new HostProviderError(
        response.error?.message || response.error?.code || `Provider operation failed: ${method}`,
        response.error?.code,
        Boolean((response.error?.details as { retryable?: unknown })?.retryable),
      );
      return safeResult<T>(response.result);
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    void result.then(
      () => span.finish('success', 'provider_result'),
      (error) => { span.fail(error, 'provider_operation_failed'); span.finish('failure'); },
    );
    return result;
  }

  private handleEvent(event: unknown): void {
    const value = event as { event?: string; revision?: number; payload?: unknown };
    if (typeof value.revision === 'number') this.revision = value.revision;
    if (value.event !== 'provider.progress' && value.event !== 'provider.job' && value.event !== 'provider.status' && value.event !== 'provider.recovery') return;
    const payload = value.payload && typeof value.payload === 'object' ? value.payload : {};
    if (value.event === 'provider.status') this.modelLists.clear();
    this.providerEventListeners.forEach((listener) => listener({ event: value.event || 'provider.status', payload }));
    const job = normalizeJob(payload);
    if (job.jobId) this.progressListeners.forEach((listener) => listener(job));
  }
  private withProjectRevision(payload: Record<string, unknown>): Record<string, unknown> {
  const status = projectService.getStatus();
  // ProjectService is the authority for the current project revision. Never
  // carry a revision from a previous project or a concurrent host mutation.
  this.projectRevision = status.revision;
  return { ...payload, ...(status.projectId ? { projectId: status.projectId } : {}), expectedRevision: this.projectRevision };
  }
  private withProjectId(payload: Record<string, unknown>): Record<string, unknown> {
    const projectId = projectService.getStatus().projectId;
    return { ...payload, ...(projectId ? { projectId } : {}) };
  }
}

function normalizeProvider(value: unknown): ProviderDescriptor {
  const row = safeResult<Record<string, unknown>>(value);
  const id = String(row.id || row.providerId || '');
  if (row.route !== 'local' && row.route !== 'cloud') throw new HostProviderError('The host returned an invalid provider route.', 'provider_unavailable');
  const route = row.route as ProviderRoute;
  const credential = row.credentialStatus;
  const credentialState = credential && typeof credential === 'object'
    ? (credential as { state?: unknown }).state
    : credential;
  const configured = Boolean(row.configured) || credentialState === 'osVault' || credentialState === 'memoryOnly' || credentialState === 'configured';
  const credentialStatus: CredentialStatus = credentialState === 'unavailable'
    ? 'unavailable' : credentialState === 'memoryOnly' ? 'memoryOnly' : credentialState === 'notRequired'
      ? 'notRequired' : configured ? 'configured' : 'absent';
  return {
    id,
    name: String(row.name || row.displayName || row.providerId || id),
    route,
    capabilities: Array.isArray(row.capabilities) ? row.capabilities as ProviderCapability[] : [],
    configured,
    credentialStatus,
    requiresCredential: typeof row.requiresCredential === 'boolean' ? row.requiresCredential : route !== 'local',
    settingsRevision: typeof row.settingsRevision === 'number' ? row.settingsRevision : undefined,
    settings: row.settings && typeof row.settings === 'object' ? row.settings as ProviderSettingsResult : undefined,
  };
}
function normalizeModel(value: unknown): ProviderModel {
  const row = safeResult<Record<string, unknown>>(value);
  return { id: String(row.id || row.modelId || ''), name: String(row.name || row.displayName || row.modelId || ''),
    providerId: typeof row.providerId === 'string' ? row.providerId : undefined,
    capabilities: Array.isArray(row.capabilities) ? row.capabilities as ProviderCapability[] : undefined,
    ...(typeof row.category === 'string' ? { category: row.category } : {}),
    ...(typeof row.description === 'string' ? { description: row.description } : {}),
    ...(typeof row.priceMicroUsd === 'number' ? { priceMicroUsd: row.priceMicroUsd } : {}),
    ...(typeof row.priceUnit === 'string' ? { priceUnit: row.priceUnit } : {}),
    ...(typeof row.outputPriceMicroUsd === 'number' ? { outputPriceMicroUsd: row.outputPriceMicroUsd } : {}) };
}
function normalizeHealth(value: unknown): ProviderHealth {
  const row = safeResult<Record<string, unknown>>(value);
  const status = row.status === 'healthy' || row.healthy === true ? 'healthy'
    : row.status === 'degraded' ? 'degraded'
      : row.status === 'unavailable' || row.healthy === false ? 'unavailable' : 'unknown';
  return { providerId: String(row.providerId || ''), status, latencyMs: typeof row.latencyMs === 'number' ? row.latencyMs : undefined, message: typeof row.message === 'string' ? row.message : undefined };
}
function normalizeJob(value: unknown): InferenceJob {
  const row = safeResult<Record<string, unknown>>(value);
  const job = row.job && typeof row.job === 'object' ? row.job as Record<string, unknown> : row;
  const status = ['queued', 'submitting', 'running', 'succeeded', 'failed', 'cancel_requested', 'cancelled', 'recovering'].includes(String(job.status)) ? String(job.status) as InferenceJob['status'] : 'unknown';
  const result = job.outputText !== undefined ? { outputText: String(job.outputText).slice(0, 65536) }
    : job.preview && typeof job.preview === 'object' ? job.preview : undefined;
  const message = typeof job.message === 'string' ? describeProviderFailure(job.message) : undefined;
  const error = status === 'failed' || status === 'cancelled'
    ? { code: status === 'cancelled' ? 'cancelled' : 'provider_failed', message, retryable: Boolean(job.retryable) }
    : undefined;
  return {
    jobId: String(job.jobId || ''), status,
    progress: typeof job.progress === 'number' ? job.progress : undefined,
    providerId: typeof job.providerId === 'string' ? job.providerId : undefined,
    modelId: typeof job.modelId === 'string' ? job.modelId : undefined,
    route: job.route === 'local' || job.route === 'cloud' ? job.route : undefined,
    capability: typeof job.capability === 'string' ? job.capability : undefined,
    result,
    ...(typeof job.outputText === 'string' ? { outputText: job.outputText.slice(0, 65536) } : {}),
    ...(typeof job.proposalAvailable === 'boolean' ? { proposalAvailable: job.proposalAvailable } : {}),
    ...(typeof job.proposalId === 'string' ? { proposalId: job.proposalId } : {}),
    ...(typeof job.preview === 'object' && job.preview ? { preview: job.preview } : {}),
    ...(Array.isArray(job.previewMaps) ? { previewMaps: job.previewMaps } : {}),
    ...(typeof job.retryable === 'boolean' ? { retryable: job.retryable } : {}),
    ...(typeof job.message === 'string' ? { message: job.message.slice(0, 256) } : {}),
    ...(error ? { error } : {}),
  } as InferenceJob;
}

frontendDiagnostics.instrumentClass(HostProviderService, 'provider_service');
export const hostProviderService = new HostProviderService();
