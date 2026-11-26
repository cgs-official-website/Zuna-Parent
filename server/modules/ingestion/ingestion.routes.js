import { Router } from 'express';
import { IngestionController } from './ingestion.controller.js';
import { apiKeyAuth } from '../../middleware/apiKeyAuth.js';

const router = Router();

// Landing page public web form submission (no API key)
router.post('/from-web-form', IngestionController.createWebFormTicket);

// ---- External product API (every route needs a signed X-Api-Key) ----
// Raise a ticket
router.post('/', apiKeyAuth, IngestionController.createExternalTicket);
// List tickets of the product that owns the key (optional ?clientEmail=&status=&page=&limit=)
router.get('/', apiKeyAuth, IngestionController.listExternalTickets);
// One ticket with its full message thread
router.get('/:id', apiKeyAuth, IngestionController.getExternalTicket);
// Customer reply on an existing ticket
router.post('/:id/messages', apiKeyAuth, IngestionController.addExternalMessage);

export default router;
