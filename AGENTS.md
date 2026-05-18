# Preset2Agent Project Instructions

## Source Preset Preservation

Preset2Agent is a compiler and runtime emulator for SillyTavern presets. The compiler phase must preserve source preset structure and raw module content as-is in the IR, PromptPlan, and trace.

Rules for parser, IR, renderer, and trace code:

1. Treat `prompts[]` as the prompt registry and `prompt_order[].order` as the effective layout and enabled-state source.
2. Preserve active and inactive source modules in parsed data.
3. Preserve source prompt content during parsing and PromptPlan export.
4. Record module classifications as metadata; classification must not remove modules from compiler output.
5. Represent environment-specific model-call behavior through explicit runtime adapters, outside the source-preserving compiler path.
6. Keep trace output complete enough to replay active prompts, macro effects, prompt ordering, dynamic slots, and budget decisions.

The MVP target is static preset replay for `夏瑾 双鱼座 Beta 0.40.json`, producing a faithful `PromptPlan + Trace` before adding writer-agent generation.
