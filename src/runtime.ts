import { parseOutput } from './output-parser.js';
import { renderPromptPlan } from './render.js';
import { applyVariablePatches } from './runtime-state.js';
import type {
  ChatCompletionProvider,
  DynamicPromptSlots,
  GenerationType,
  PresetBundle,
  PromptMessage,
  PromptOrderProfile,
  ProviderRequest,
  RuntimeCritic,
  RuntimeReviewTrace,
  RuntimeState,
  RuntimeTrace,
  RuntimeTurnResult,
  RuntimeValidator,
  WorldInfoInput,
} from './types.js';

export type RuntimeProviderOptions = {
  model: string;
  stream?: boolean;
};

export type RunPresetAgentTurnInput = {
  bundle: PresetBundle;
  profile: PromptOrderProfile;
  runtimeState: RuntimeState;
  provider: ChatCompletionProvider;
  providerOptions: RuntimeProviderOptions;
  dynamicSlots?: DynamicPromptSlots;
  historyMessages?: PromptMessage[];
  worldInfo?: WorldInfoInput;
  generationType?: GenerationType;
  validators?: RuntimeValidator[];
  critics?: RuntimeCritic[];
};

function buildProviderRequest(input: {
  plan: RuntimeTurnResult['plan'];
  bundle: PresetBundle;
  model: string;
  stream: boolean;
}): ProviderRequest {
  const { plan, bundle, model, stream } = input;
  return {
    model,
    messages: plan.messages.map(({ role, content }) => ({ role, content })),
    temperature: bundle.modelSettings.temperature,
    topP: bundle.modelSettings.topP,
    maxTokens: bundle.modelSettings.maxOutputTokens,
    stream,
    metadata: {
      presetName: plan.meta.presetName,
      profileId: plan.meta.profileId,
      generationType: plan.meta.generationType,
    },
  };
}

async function runReviews(input: {
  validators: RuntimeValidator[];
  critics: RuntimeCritic[];
  output: RuntimeTurnResult['output'];
  plan: RuntimeTurnResult['plan'];
}): Promise<RuntimeReviewTrace[]> {
  const traces: RuntimeReviewTrace[] = [];

  for (const validator of input.validators) {
    try {
      const result = await validator.check(input.output, input.plan);
      traces.push({ ...result, name: result.name || validator.name, kind: 'validator' });
    } catch (error) {
      traces.push({
        name: validator.name,
        kind: 'validator',
        status: 'fail',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  for (const critic of input.critics) {
    try {
      const result = await critic.review(input.output, input.plan);
      traces.push({ ...result, name: result.name || critic.name, kind: 'critic' });
    } catch (error) {
      traces.push({
        name: critic.name,
        kind: 'critic',
        status: 'fail',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return traces;
}

function buildRuntimeTrace(input: {
  provider: ChatCompletionProvider;
  request: ProviderRequest;
  response: RuntimeTurnResult['providerResponse'];
  output: RuntimeTurnResult['output'];
  plan: RuntimeTurnResult['plan'];
  reviews: RuntimeReviewTrace[];
}): RuntimeTrace {
  return {
    provider: {
      name: input.provider.name,
      model: input.response.model,
      messageCount: input.request.messages.length,
      responseId: input.response.id,
      usage: input.response.usage,
    },
    output: {
      textLength: input.output.text.length,
      statusBlockCount: input.output.statusBlocks.length,
      actionOptionCount: input.output.actionOptions.length,
      variablePatchCount: input.output.variablePatches.length,
    },
    generationTrace: input.plan.trace,
    reviews: input.reviews,
  };
}

export async function runPresetAgentTurn(
  input: RunPresetAgentTurnInput,
): Promise<RuntimeTurnResult> {
  const plan = renderPromptPlan({
    bundle: input.bundle,
    profile: input.profile,
    dynamicSlots: input.dynamicSlots,
    runtimeState: input.runtimeState,
    historyMessages: input.historyMessages,
    worldInfo: input.worldInfo,
    generationType: input.generationType ?? 'normal',
  });

  const providerRequest = buildProviderRequest({
    plan,
    bundle: input.bundle,
    model: input.providerOptions.model,
    stream: input.providerOptions.stream ?? false,
  });

  const providerResponse = await input.provider.complete(providerRequest);
  const output = parseOutput(providerResponse.text);
  const stateAfterRender: RuntimeState = {
    ...input.runtimeState,
    variables: plan.variablesAfterRender,
  };
  const stateAfter = applyVariablePatches(stateAfterRender, output.variablePatches);

  const reviews = await runReviews({
    validators: input.validators ?? [],
    critics: input.critics ?? [],
    output,
    plan,
  });

  const trace = buildRuntimeTrace({
    provider: input.provider,
    request: providerRequest,
    response: providerResponse,
    output,
    plan,
    reviews,
  });

  return {
    plan,
    providerRequest,
    providerResponse,
    output,
    stateAfter,
    trace,
  };
}
