import { AgentRuntimeHealth, V2FallbackState, V2ProviderHealthDTO, V2ProviderListItemDTO } from '@agent-im/shared';
import { agentRuntimeRegistry } from '../agent-runtime';
import { redactCoordinatorV2Value } from './coordinator-v2-logs';

const DEFAULT_MODELS: Record<string, string> = {
  mock: 'mock',
  qwen: 'qwen-plus',
  deepseek: 'deepseek-v4-flash',
};

export interface ProviderSelectionInput {
  providers?: string[];
  allowFallback?: boolean;
}

export interface ProviderSelection {
  requestedProviders: string[];
  primaryProvider: string;
  fallbackAllowed: boolean;
  fallbackState: V2FallbackState;
}

export function selectCoordinatorV2Providers(input: ProviderSelectionInput): ProviderSelection {
  const requestedProviders = (input.providers?.length ? input.providers : ['mock']).map((provider) => provider.trim()).filter(Boolean);
  const primaryProvider = requestedProviders[0] || 'mock';
  return {
    requestedProviders: requestedProviders.length > 0 ? requestedProviders : ['mock'],
    primaryProvider,
    fallbackAllowed: input.allowFallback === true,
    fallbackState: requestedProviders.length > 1 ? V2FallbackState.AVAILABLE : V2FallbackState.NONE,
  };
}

export function listCoordinatorV2Providers(): V2ProviderListItemDTO[] {
  return agentRuntimeRegistry.listAdapters().map((adapter) => ({
    id: adapter.id,
    provider: adapter.provider,
    runtime: adapter.runtime,
    capabilities: adapter.capabilities,
    defaultModels: adapter.capabilities.models,
    fallbackCapable: adapter.capabilities.fallback,
  }));
}

export function getCoordinatorV2ProviderHealth(provider: string, model = DEFAULT_MODELS[provider] || provider): V2ProviderHealthDTO {
  let health: AgentRuntimeHealth;
  try {
    health = agentRuntimeRegistry.health(provider, model);
  } catch (error) {
    return {
      provider,
      model,
      adapterId: 'unavailable',
      available: false,
      capabilities: {
        invocation: false,
        stream: false,
        session: false,
        tools: false,
        cancel: false,
        fallback: false,
        safety: false,
        collaboration: false,
        models: [],
      },
      unavailableReason: 'Provider health check failed',
      redactedError: redactCoordinatorV2Value(error instanceof Error ? error.message : String(error)) as string,
    };
  }

  return {
    provider: health.provider,
    model: health.model,
    adapterId: health.adapterId,
    available: health.available,
    capabilities: health.capabilities,
    unavailableReason: health.unavailableReason ? (redactCoordinatorV2Value(health.unavailableReason) as string) : undefined,
    redactedError: health.status.lastError ? (redactCoordinatorV2Value(health.status.lastError) as string) : undefined,
  };
}

export function prepareProviderInvoke(provider: string, allowFallback: boolean, model = DEFAULT_MODELS[provider] || provider) {
  return {
    provider,
    model,
    parameters: {
      allowMockFallback: allowFallback,
    },
  };
}

export function assertExplicitFallbackPolicy(selection: ProviderSelection, actualProvider: string): V2FallbackState {
  if (actualProvider === selection.primaryProvider) {
    return selection.fallbackState === V2FallbackState.AVAILABLE ? V2FallbackState.AVAILABLE : V2FallbackState.NONE;
  }
  if (!selection.fallbackAllowed) {
    throw new Error(`Provider fallback from ${selection.primaryProvider} to ${actualProvider} is not allowed`);
  }
  return V2FallbackState.USED;
}

export function recordProviderUsageMetadata(provider: string, actualProvider: string, fallbackUsed: boolean, fallbackReason?: string) {
  return {
    requestedProvider: provider,
    actualProvider,
    fallbackUsed,
    fallbackReason: fallbackReason || null,
    recordedAt: new Date().toISOString(),
  };
}
