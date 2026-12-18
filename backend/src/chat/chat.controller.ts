import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ChatService } from './chat.service';

@Controller('trips/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** Whether the server can chat; the frontend hides the button when not. */
  @Get()
  status() {
    return { enabled: this.chat.enabled };
  }

  /**
   * Answers one message as a stream of JSON lines (progress, results, then the reply), since a
   * comparison takes about a minute. Each call costs model requests and searches: tighter limit.
   */
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async send(@Body() body: unknown, @Res() res: Response) {
    // Before any header is written, so a bad request still gets a normal error response.
    const turns = this.chat.validate(body);
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders();
    // A traveler who leaves stops the searches still to run.
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    await this.chat.reply(turns, (event) => res.write(`${JSON.stringify(event)}\n`), abort.signal);
    res.end();
  }
}
