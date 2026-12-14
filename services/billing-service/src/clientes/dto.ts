import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, Length, Matches } from 'class-validator';
import { CATEGORIAS, Categoria } from './cliente.entity';

export class CrearClienteDto {
  @ApiProperty({ example: 'Lucía Fernández' })
  @IsString()
  @IsNotEmpty()
  nombre!: string;

  @ApiProperty({ example: '27301234567', description: 'CUIT sin guiones (11 dígitos)' })
  @Matches(/^\d{11}$/, { message: 'El CUIT debe tener 11 dígitos sin guiones' })
  cuit!: string;

  @ApiProperty({ enum: CATEGORIAS, example: 'C' })
  @IsIn(CATEGORIAS as unknown as string[])
  categoria!: Categoria;

  @ApiPropertyOptional({ enum: ['servicios', 'bienes'], default: 'servicios' })
  @IsOptional()
  @IsIn(['servicios', 'bienes'])
  actividad?: 'servicios' | 'bienes';
}

export class ActualizarCategoriaDto {
  @ApiProperty({ enum: CATEGORIAS, example: 'D' })
  @IsIn(CATEGORIAS as unknown as string[])
  @Length(1, 1)
  categoria!: Categoria;
}
