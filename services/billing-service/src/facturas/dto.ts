import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsNumber, IsOptional, IsPositive, IsString, Max, Min } from 'class-validator';

export class EmitirFacturaDto {
  @ApiProperty({ example: 1, description: 'Punto de venta' })
  @IsInt()
  @Min(1)
  @Max(99999)
  puntoDeVenta!: number;

  @ApiProperty({ example: '2026-11-15', description: 'Fecha de emisión (YYYY-MM-DD)' })
  @IsDateString({ strict: true })
  fecha!: string;

  @ApiProperty({ example: 350000, description: 'Importe total en ARS' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  monto!: number;

  @ApiPropertyOptional({ example: 'Honorarios noviembre' })
  @IsOptional()
  @IsString()
  concepto?: string;
}
