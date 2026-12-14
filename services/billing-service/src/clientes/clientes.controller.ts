import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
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
  emitirFactura(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmitirFacturaDto) {
    return this.facturas.emitir(id, dto);
  }

  @ApiTags('facturas')
  @Get(':id/facturas')
  listarFacturas(@Param('id', ParseUUIDPipe) id: string) {
    return this.facturas.listarPorCliente(id);
  }
}
