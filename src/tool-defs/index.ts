import agentsTool from './tools/agents';
import agentSchedulesTool from './tools/agent-schedules';
import agentMessagesTool from './tools/agent-messages';
import aiConversationTool from './tools/ai-conversation';
import audiencesTool from './tools/audiences';
import boardsTool from './tools/boards';
import calendarTool from './tools/calendar';
import campaignsTool from './tools/campaigns';
import chatsTool from './tools/chats';
import contactsTool from './tools/contacts';
import engineTool from './tools/engine';
import filesTool from './tools/files';
import groupsTool from './tools/groups';
import scheduledMessagesTool from './tools/scheduled-messages';
import sunoTool from './tools/suno';
import utilsTool from './tools/utils';
import webhooksTool from './tools/webhooks';
import imagesTool from './tools/images';
import voiceTool from './tools/voice';
import browsePageTool from './tools/browse-page';
import reportCapabilityGapTool from './tools/report-capability-gap';
import followupsTool from './tools/followups';
import qualifyLeadTool from './tools/qualify-lead';
import flagAttentionTool from './tools/flag-attention';
import memoryReadTool from './tools/memory-read';
import memoryWriteTool from './tools/memory-write';
import sendToChatTool from './tools/send-to-chat';
import tasksTool from './tools/tasks';
import draftsTool from './tools/drafts';
import memoryTool from './tools/memory';
import reportAssistantGapTool from './tools/report-assistant-gap';
import browserTool from './tools/browser';
import schedulesTool from './tools/schedules';
import sitesTool from './tools/sites';
import connectionsTool from './tools/connections';

export const TOOL_DEFS = [
  agentsTool,
  agentSchedulesTool,
  aiConversationTool,
  audiencesTool,
  boardsTool,
  campaignsTool,
  chatsTool,
  contactsTool,
  engineTool,
  filesTool,
  groupsTool,
  scheduledMessagesTool,
  sunoTool,
  utilsTool,
  webhooksTool,
] as const;

export {
  agentMessagesTool,
  agentsTool,
  agentSchedulesTool,
  aiConversationTool,
  audiencesTool,
  boardsTool,
  browsePageTool,
  reportCapabilityGapTool,
  followupsTool,
  qualifyLeadTool,
  flagAttentionTool,
  memoryReadTool,
  memoryWriteTool,
  sendToChatTool,
  tasksTool,
  draftsTool,
  memoryTool,
  reportAssistantGapTool,
  browserTool,
  schedulesTool,
  sitesTool,
  connectionsTool,
  calendarTool,
  campaignsTool,
  chatsTool,
  contactsTool,
  engineTool,
  filesTool,
  groupsTool,
  imagesTool,
  voiceTool,
  scheduledMessagesTool,
  sunoTool,
  utilsTool,
  webhooksTool,
};

export type { BlueticksAgentMessagingApi, BlueticksAgentMessageSend, BlueticksSurface, BlueticksAudiencesApi, BlueticksBoardsApi, BlueticksCalendarApi, BlueticksCampaignsApi, BlueticksChatsApi, BlueticksContactsApi, BlueticksEnginesApi, BlueticksFilesApi, BlueticksGroupsApi, BlueticksMessagesApi, BlueticksSunoApi, BlueticksTasksApi, BlueticksUtilsApi, BlueticksWebhooksApi } from './surface';
export type { ToolResult, ToolContentBlock, ToolImageMime } from './errors';
export { toolText } from './errors';
