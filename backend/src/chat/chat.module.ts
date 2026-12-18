import { Module } from '@nestjs/common';
import { ToolsModule } from '../tools/tools.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatTools } from './chat.tools';
import { CHAT_MODEL, ChatModel, GroqClient } from './groq.client';

/** Optional, like the database: without GROQ_API_KEY there is no chat and the rest works as before. */
@Module({
  imports: [ToolsModule],
  controllers: [ChatController],
  providers: [
    ChatService,
    ChatTools,
    {
      provide: CHAT_MODEL,
      useFactory: (): ChatModel | null =>
        process.env.GROQ_API_KEY ? new GroqClient(process.env.GROQ_API_KEY) : null,
    },
  ],
})
export class ChatModule {}
