import { z } from "zod";
import type { BlueticksSurface } from "../surface";
import { actionSchemaToJsonSchema } from "../schema";
import { toolErrorResult, type ToolResult } from "../errors";

const service = z.string().min(1).max(100);

const actions = {
  list: z.object({ query: z.string().min(1).max(100).optional() }).strict(),
  connect: z.object({ service, phone: z.string().min(1).max(40).optional() }).strict(),
  disconnect: z.object({ service }).strict(),
  start_trial: z.object({}).strict(),
  credits: z.object({}).strict(),
  plans: z.object({}).strict(),
  help: z.object({ topic: z.string().min(2).max(200) }).strict(),
  offer_telegram: z.object({}).strict(),
  telegram_link: z.object({}).strict(),
  imessage_link: z.object({}).strict(),
  create_whatsapp_chat: z.object({}).strict(),
};

type ConnectionsFlatInput = { action: string; [field: string]: unknown };

const connectionsTool = {
  name: "connections" as const,
  description: [
    "Outside services connected to this personal assistant conversation (Gmail, Google Calendar, Notion, Slack…).",
    "",
    "Actions:",
    "  - list: {query?} returns {connected: [{service, name, status}], available: [{service, name, summary}]}. With",
    "    query, available holds the services matching that name. Check it before saying what is connected.",
    "  - connect: {service, phone?} returns {sign_in_url, …}: a link the owner opens to sign in and approve at that service.",
    "    Every call returns a NEW link, valid for one hour, that replaces any earlier one: call it again whenever your",
    "    reply needs the link (the owner asked to connect, or asked for something only that service gives) and give",
    "    the link it returned now, on its own line. Never refer to a link from an earlier message. After they approve",
    "    you can read from the service from the next message; changing things in it is not enabled. A service that",
    "    needs an API key cannot be connected here. For service whatsapp_gateway in a web chat, phone is the number the",
    "    owner typed (with its country code): pass it, never log or repeat it.",
    "  - disconnect: {service} removes the connection. Only when the owner asked.",
    "  - start_trial: {} when the owner asks to start or try the free Pro trial. It starts NOTHING: it returns a card",
    "    with the trial's terms that the owner approves (yes N); the trial starts only then. If the trial cannot be",
    "    started it answers why, with the page to use: pass that on.",
    "  - credits: {} returns {left, add_credits_url}: the owner's credit balance in whole credits (left null: it could",
    "    not be read right now). ANY question about their credits or balance (\"כמה קרדיטים נשארו לי?\", \"מה היתרה",
    "    שלי?\", \"how many credits do I have\"): call it and answer with the number only, never what anything costs.",
    "    Never answer that you cannot check the balance. When left is null, say once that it could not be read just",
    "    now, with add_credits_url alone on its own line (the balance is shown there).",
    "  - plans: {} returns the facts for ANY question about plans, prices, what a plan includes, the free trial (the",
    "    \"free week\"), being charged, cancelling, refunds, or what happens when credits run out: the live prices per",
    "    seat (plans; null: they could not be read now, then give plans_url and no figure), the owner's own plan",
    "    (your_plan), the trial's terms, how to cancel and what credits stop. Answer only from it.",
    "  - help: {topic} \"how do I…\" about Blueticks itself (scheduling, recurring messages, campaigns, contact lists,",
    "    the extension and the always-on connection, agents, templates, labels, team members…): topic is a few ENGLISH",
    "    keywords (\"schedule recurring message\"). Returns {found, articles: [{title, text}], where_in_the_app, note}:",
    "    the team's help articles, and where each part of the web app is (its menu name and buttons in the owner's",
    "    language, and its link). Also for \"where is X in the app / which menu\". Answer from them, never from memory.",
    "  - offer_telegram: {} the one-time offer to talk to you on Telegram too. Call it only when the line about the",
    "    owner says Telegram may be offered. Returns {offered, tg_link?, note}: follow the note. offered false: do not",
    "    bring up Telegram (a link they ASKED for is telegram_link). Never write a Telegram link yourself.",
    "  - telegram_link: {} the owner ASKED for the Telegram link (or a new one, an old one expired): returns {tg_link,",
    "    note} any time, offered before or not. Give it as the note says. Never write a Telegram link yourself. Only",
    "    for TELEGRAM: never for a request about WhatsApp.",
    "  - imessage_link: {} the owner asked to talk to you on iMessage, or for the iMessage link (or a new one): returns",
    "    {imessage_link, note}, a link that opens iMessage on their iPhone or Mac with the link message typed in. Give",
    "    it as the note says. iMessage is available: never answer that it is not without calling this. Never write an",
    "    iMessage link or number yourself. Only for iMESSAGE: never for a request about WhatsApp or Telegram.",
    "  - create_whatsapp_chat: {} makes the owner's WhatsApp chat with you (pinned in their WhatsApp), the same as the",
    "    site's \"Create a new chat\" button. Call it when the owner says yes to making a new WhatsApp chat (\"כן\",",
    "    \"כן תיצור\", \"yes, create it\") after you or a line said the chat is gone or that there is none, or when they",
    "    ask you to make it. Returns {created, reason?, note}: follow the note. A chat that is there, or could not be",
    "    checked, is never replaced. A WhatsApp chat request is ALWAYS this action: never answer it with a Telegram or",
    "    iMessage link (telegram_link / offer_telegram) or any other channel.",
    "Connecting Gmail never lets you send an email yourself: how email goes out (or that it does not yet) is in each connected service's `access`.",
  ].join("\n"),
  inputSchema: actionSchemaToJsonSchema(actions),
  actionSchemas: actions,
  annotations: {
    list: { readOnlyHint: true },
    connect: {},
    disconnect: { destructiveHint: true },
    start_trial: {},
    credits: { readOnlyHint: true },
    plans: { readOnlyHint: true },
    help: { readOnlyHint: true },
    offer_telegram: {},
    telegram_link: {},
    imessage_link: {},
    create_whatsapp_chat: {},
  },
  async dispatch(input: ConnectionsFlatInput, client: Pick<BlueticksSurface, "connections">): Promise<ToolResult> {
    try {
      if (!client.connections) {
        throw Object.assign(new Error("connections is only available in your personal assistant conversation."), { code: 400, name: "BadRequest" });
      }
      const { action, ...args } = input;
      let data: unknown;
      if (action === "list") data = await client.connections.list(actions.list.parse(args));
      else if (action === "connect") data = await client.connections.connect(actions.connect.parse(args));
      else if (action === "disconnect") data = await client.connections.disconnect(actions.disconnect.parse(args));
      else if (action === "start_trial") {
        actions.start_trial.parse(args);
        if (!client.connections.startTrial) {
          throw Object.assign(new Error("The free trial can be started only from your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.startTrial();
      }
      else if (action === "credits") {
        actions.credits.parse(args);
        if (!client.connections.credits) {
          throw Object.assign(new Error("The credit balance can be read only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.credits();
      }
      else if (action === "plans") {
        actions.plans.parse(args);
        if (!client.connections.plans) {
          throw Object.assign(new Error("Plans and billing can be read only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.plans();
      }
      else if (action === "help") {
        const { topic } = actions.help.parse(args);
        if (!client.connections.help) {
          throw Object.assign(new Error("Product help can be read only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.help({ topic });
      }
      else if (action === "offer_telegram") {
        actions.offer_telegram.parse(args);
        if (!client.connections.offerTelegram) {
          throw Object.assign(new Error("Telegram can be offered only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.offerTelegram();
      }
      else if (action === "telegram_link") {
        actions.telegram_link.parse(args);
        if (!client.connections.telegramLink) {
          throw Object.assign(new Error("The Telegram link can be given only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.telegramLink();
      }
      else if (action === "imessage_link") {
        actions.imessage_link.parse(args);
        if (!client.connections.imessageLink) {
          throw Object.assign(new Error("The iMessage link can be given only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.imessageLink();
      }
      else if (action === "create_whatsapp_chat") {
        actions.create_whatsapp_chat.parse(args);
        if (!client.connections.createWhatsAppChat) {
          throw Object.assign(new Error("The WhatsApp chat can be made only in your personal assistant conversation."), { code: 400, name: "BadRequest" });
        }
        data = await client.connections.createWhatsAppChat();
      }
      else throw Object.assign(new Error("Unsupported connections action."), { code: 400, name: "BadRequest" });
      return { content: [{ type: "text", text: JSON.stringify(data) }] };
    } catch (err) {
      return toolErrorResult(err);
    }
  },
};

export default connectionsTool;
