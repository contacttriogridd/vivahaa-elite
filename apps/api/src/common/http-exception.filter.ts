import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodError } from 'zod';
import type { AuthedRequest } from './decorators';
import { zodFieldErrors } from './zod';

/** One error shape for every failure: { statusCode, error, message, fieldErrors?, requestId }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<AuthedRequest>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Something went wrong. Please try again.';
    let fieldErrors: Record<string, string> | undefined;
    let code: string | undefined;

    if (exception instanceof ThrottlerException) {
      status = HttpStatus.TOO_MANY_REQUESTS;
      message = 'Too many requests. Please wait a moment and try again.';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else if (body && typeof body === 'object') {
        const b = body as { message?: string | string[]; fieldErrors?: Record<string, string>; code?: string };
        message = Array.isArray(b.message) ? b.message.join(', ') : b.message ?? exception.message;
        fieldErrors = b.fieldErrors;
        code = b.code;
      }
    } else if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      message = 'Please correct the highlighted fields';
      fieldErrors = zodFieldErrors(exception);
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        message = 'This record already exists.';
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        message = 'The requested record was not found.';
      } else if (exception.code === 'P2034') {
        status = HttpStatus.CONFLICT;
        message = 'This record was changed by someone else. Please retry.';
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      // Usually a filter value outside an enum (for example ?status=UNKNOWN). Logged in case it is a code bug.
      status = HttpStatus.BAD_REQUEST;
      message = 'The request contains a value that is not allowed.';
      this.logger.warn(`${req.method} ${req.originalUrl} [${req.requestId}] rejected by query validation`);
    }

    if (status === HttpStatus.SERVICE_UNAVAILABLE && code) {
      // An optional integration that is switched off (for example payments without keys): expected, not a fault.
      this.logger.warn(`${req.method} ${req.originalUrl} [${req.requestId}] ${code}`);
    } else if (status >= 500) {
      this.logger.error(`${req.method} ${req.originalUrl} [${req.requestId}]`, exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(status).json({
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      ...(code ? { code } : {}),
      ...(fieldErrors ? { fieldErrors } : {}),
      requestId: req.requestId,
    });
  }
}
