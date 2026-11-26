import { IngestionService } from './ingestion.service.js';
import {
  externalTicketSchema,
  webFormTicketSchema,
  listExternalTicketsQuerySchema,
  externalTicketLookupQuerySchema,
  externalMessageSchema
} from './ingestion.validator.js';

function handleZod(error, res, next) {
  if (error.name === 'ZodError') {
    return res.status(400).json({
      success: false,
      error: { message: 'Validation failed', details: error.errors }
    });
  }
  return next(error);
}

export class IngestionController {
  static async createExternalTicket(req, res, next) {
    try {
      const validated = externalTicketSchema.parse(req.body);
      const result = await IngestionService.createExternalTicket(req.product, validated);

      return res.status(201).json({
        success: true,
        data: result
      });
    } catch (error) {
      if (error.name === 'ZodError') {
        return res.status(400).json({
          success: false,
          error: { message: 'Validation failed', details: error.errors }
        });
      }
      next(error);
    }
  }

  static async createWebFormTicket(req, res, next) {
    try {
      const validated = webFormTicketSchema.parse(req.body);
      const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
      const result = await IngestionService.createWebFormTicket(validated, clientIp);

      return res.status(201).json({
        success: true,
        data: result
      });
    } catch (error) {
      if (error.name === 'ZodError') {
        return res.status(400).json({
          success: false,
          error: { message: 'Validation failed', details: error.errors }
        });
      }
      next(error);
    }
  }

  static async listExternalTickets(req, res, next) {
    try {
      const query = listExternalTicketsQuerySchema.parse(req.query);
      const result = await IngestionService.listExternalTickets(req.product, query);
      return res.status(200).json({ success: true, data: result.data, meta: result.meta });
    } catch (error) {
      return handleZod(error, res, next);
    }
  }

  static async getExternalTicket(req, res, next) {
    try {
      const { clientEmail } = externalTicketLookupQuerySchema.parse(req.query);
      const ticket = await IngestionService.getExternalTicket(req.product, req.params.id, clientEmail);
      return res.status(200).json({ success: true, data: ticket });
    } catch (error) {
      return handleZod(error, res, next);
    }
  }

  static async addExternalMessage(req, res, next) {
    try {
      const validated = externalMessageSchema.parse(req.body);
      const message = await IngestionService.addExternalMessage(req.product, req.params.id, validated);
      return res.status(201).json({ success: true, data: message });
    } catch (error) {
      return handleZod(error, res, next);
    }
  }
}
