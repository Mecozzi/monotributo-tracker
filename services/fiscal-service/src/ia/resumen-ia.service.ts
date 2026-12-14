import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import { ClienteFiscal, SituacionFiscal, Alerta } from '../fiscal/entidades';

export interface ResumenIA {
  resumen: string;
  fuente: 'ia' | 'reglas';
}

/**
 * Genera un resumen en lenguaje natural de la situación fiscal de un cliente.
 * Usa la API de Claude si hay ANTHROPIC_API_KEY; si no (o si falla), cae a un
 * resumen armado con reglas, así el sistema funciona igual sin IA.
 */
@Injectable()
export class ResumenIAService {
  private readonly logger = new Logger(ResumenIAService.name);
  private readonly cliente: Anthropic | null;
  private readonly modelo = process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5';

  constructor() {
    this.cliente = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
  }

  async generar(cliente: ClienteFiscal, s: SituacionFiscal | null, alertas: Alerta[]): Promise<ResumenIA> {
    if (!s) return { resumen: `${cliente.nombre} todavía no tiene facturación registrada.`, fuente: 'reglas' };
    if (!this.cliente) return { resumen: this.resumenPorReglas(cliente, s), fuente: 'reglas' };

    try {
      const respuesta = await this.cliente.messages.create({
        model: this.modelo,
        max_tokens: 400,
        system:
          'Sos un asistente contable argentino. Explicás la situación de un monotributista en 3 o 4 oraciones, ' +
          'en español rioplatense, claro y sin tecnicismos. No inventes datos: usá solo los que te pasan. ' +
          'Cerrá con una recomendación concreta.',
        messages: [
          {
            role: 'user',
            content: JSON.stringify({
              cliente: { nombre: cliente.nombre, categoria: cliente.categoria, actividad: cliente.actividad },
              situacion: s,
              ultimasAlertas: alertas.slice(0, 3).map((a) => ({ nivel: a.nivel, mensaje: a.mensaje })),
            }),
          },
        ],
      });
      const texto = respuesta.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      return { resumen: texto || this.resumenPorReglas(cliente, s), fuente: texto ? 'ia' : 'reglas' };
    } catch (err) {
      this.logger.error(`Fallo la llamada a la API de IA, uso reglas: ${(err as Error).message}`);
      return { resumen: this.resumenPorReglas(cliente, s), fuente: 'reglas' };
    }
  }

  resumenPorReglas(c: ClienteFiscal, s: SituacionFiscal): string {
    const pesos = (n: number) => `$${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
    const base = `${c.nombre} (categoría ${c.categoria}) facturó ${pesos(s.total12Meses)} en los últimos 12 meses, el ${s.porcentajeUso}% de su tope.`;
    switch (s.nivel) {
      case 'PROXIMO_A_TOPE':
        return `${base} Le quedan ${pesos(s.margenDisponible)} de margen: conviene planificar la próxima recategorización.`;
      case 'RECATEGORIZAR':
        return `${base} Superó el tope y debería pasar a la categoría ${s.categoriaSugerida} en la próxima recategorización.`;
      case 'EXCLUSION':
        return `${base} Supera la categoría máxima habilitada: hay que evaluar el pase al régimen general.`;
      default:
        return `${base} Está dentro de los parámetros de su categoría.`;
    }
  }
}
