import { Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { ResumenIAService } from '../ia/resumen-ia.service';
import { FiscalService } from './fiscal.service';

@ApiTags('fiscal')
@Controller()
export class FiscalController {
  constructor(
    private readonly fiscal: FiscalService,
    private readonly ia: ResumenIAService,
  ) {}

  @Get('situacion')
  listar() {
    return this.fiscal.listarSituaciones();
  }

  @Get('situacion/:clienteId')
  obtener(@Param('clienteId', ParseUUIDPipe) clienteId: string) {
    return this.fiscal.obtenerSituacion(clienteId);
  }

  @Post('situacion/:clienteId/resumen')
  async resumen(@Param('clienteId', ParseUUIDPipe) clienteId: string) {
    const { cliente, situacion, alertas } = await this.fiscal.obtenerSituacion(clienteId);
    return this.ia.generar(cliente, situacion, alertas);
  }

  @Get('alertas')
  @ApiQuery({ name: 'clienteId', required: false })
  alertas(@Query('clienteId') clienteId?: string) {
    return this.fiscal.listarAlertas(clienteId);
  }

  @Get('topes')
  topes() {
    return this.fiscal.topesVigentes();
  }

  @Get('health')
  health() {
    return { status: 'ok', servicio: 'fiscal-service' };
  }
}
