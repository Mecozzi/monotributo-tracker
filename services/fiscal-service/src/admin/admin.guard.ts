import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

/** Endpoints operativos (DLQ, reprocesos): requieren X-Admin-Token. Sin ADMIN_TOKEN configurado, quedan deshabilitados. */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const esperado = process.env.ADMIN_TOKEN;
    if (!esperado) throw new ServiceUnavailableException('Endpoints de administración deshabilitados (falta ADMIN_TOKEN).');
    const recibido = String(ctx.switchToHttp().getRequest().headers['x-admin-token'] ?? '');
    const a = Buffer.from(recibido);
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return true;
  }
}
