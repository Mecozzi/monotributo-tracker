import { Body, Controller, Get, Headers, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Res } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { EmitirFacturaDto } from '../facturas/dto';
import { FacturasService } from '../facturas/facturas.service';
import { ClientesService } from './clientes.service';
import { ActualizarCategoriaDto, CrearClienteDto } from './dto';

@ApiTags('clientes')
@Controller('clientes')
export class ClientesController {
  constructor(
    private readonly clientes: ClientesService,
    private readonly facturas: FacturasService,
  ) {}

  @Post()
  crear(@Body() dto: CrearClienteDto) {
    return this.clientes.crear(dto);
  }

  @Get()
  listar() {
    return this.clientes.listar();
  }

  @Get(':id')
  obtener(@Param('id', ParseUUIDPipe) id: string) {
    return this.clientes.obtener(id);
  }

  @Patch(':id/categoria')
  recategorizar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarCategoriaDto) {
    return this.clientes.recategorizar(id, dto.categoria);
  }

  @ApiTags('facturas')
  @Post(':id/facturas')
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Clave única por intento de emisión: reintentar con la misma clave no duplica la factura.' })
  async emitirFactura(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EmitirFacturaDto,
    @Res({ passthrough: true }) res: Response,
    @Headers('idempotency-key') clave?: string,
  ) {
    const r = await this.facturas.emitir(id, dto, clave?.slice(0, 100));
    if (r.repetida) {
      res.status(HttpStatus.OK); // 200 en vez de 201: no se creó nada nuevo
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return r.factura;
  }

  @ApiTags('facturas')
  @Get(':id/facturas')
  listarFacturas(@Param('id', ParseUUIDPipe) id: string) {
    return this.facturas.listarPorCliente(id);
  }
}
