export {
  AGENT_BOOTLOADER_BEGIN,
  AGENT_BOOTLOADER_BLOCK,
  AGENT_BOOTLOADER_END,
  AGENT_BOOTLOADER_MAX_TOKENS,
  estimateTokens,
  isAgentRulesOptedOut,
  renderBootloaderDocument,
  stripLegacyAgentTemplate,
  upsertAgentBootloader,
  type AgentBootloaderOptions,
  type AgentBootloaderResult,
} from "./bootloader.js";
