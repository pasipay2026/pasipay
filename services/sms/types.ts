export type SmsSendRequest = {
  to: string[];
  message: string;
  senderId?: string;
};

export interface SmsProvider {
  send(request: SmsSendRequest): Promise<{ providerMessageIds: string[] }>;
}

