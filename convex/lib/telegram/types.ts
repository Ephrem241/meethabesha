/** The subset of the Telegram Bot API types the bot uses. */

export type TgUser = {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};

export type TgChat = { id: number; type: "private" | "group" | "supergroup" | "channel" };

export type TgSuccessfulPayment = {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id?: string;
};

export type TgMessage = {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  date: number;
  text?: string;
  caption?: string;
  photo?: TgPhotoSize[];
  document?: TgDocument;
  successful_payment?: TgSuccessfulPayment;
};

export type TgPhotoSize = { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number };
export type TgDocument = { file_id: string; file_unique_id: string; file_name?: string; mime_type?: string; file_size?: number };
export type TgFile = { file_id: string; file_size?: number; file_path?: string };

export type TgCallbackQuery = {
  id: string;
  from: TgUser;
  message?: { message_id: number; chat: TgChat };
  data?: string;
};

export type TgPreCheckoutQuery = {
  id: string;
  from: TgUser;
  currency: string;
  total_amount: number;
  invoice_payload: string;
};

export type TgChatMemberUpdated = {
  chat: TgChat;
  from: TgUser;
  new_chat_member: { status: string };
};

export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
  pre_checkout_query?: TgPreCheckoutQuery;
  my_chat_member?: TgChatMemberUpdated;
};

export type InlineButton =
  | { text: string; callback_data: string }
  | { text: string; url: string }
  | { text: string; web_app: { url: string } };

export type InlineKeyboard = { inline_keyboard: InlineButton[][] };

/** The persistent keyboard shown in place of the phone keyboard. A tap sends the label as text. */
export type ReplyKeyboard = {
  keyboard: { text: string }[][];
  resize_keyboard: true;
  is_persistent: true;
  input_field_placeholder?: string;
};

export type ReplyMarkup = InlineKeyboard | ReplyKeyboard;
