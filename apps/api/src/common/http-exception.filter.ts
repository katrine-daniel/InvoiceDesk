import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, type LoggerService } from '@nestjs/common';
import type { Response } from 'express';

/**
 * One place that turns errors into responses. HttpExceptions keep their body; any other error becomes
 * a plain 500 with the request id (so a user can quote it) and is logged with its stack, never sent.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: LoggerService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = res.locals?.requestId as string | undefined;
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (status >= 500) this.logger.error({ msg: exception.message, requestId }, exception.stack, 'Exceptions');
      res.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
      return;
    }
    // Errors from Express middleware such as the JSON body parser carry a 4xx status.
    const status = (exception as { status?: unknown })?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ statusCode: status, message: 'The request could not be read.' });
      return;
    }
    const error = exception instanceof Error ? exception : new Error(String(exception));
    this.logger.error({ msg: error.message, requestId }, error.stack, 'Exceptions');
    res.status(500).json({ statusCode: 500, message: 'Internal server error', requestId });
  }
}
