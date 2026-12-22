import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { searchMaharashtraPlaces } from '../services/placeSearchService.js';

const searchQuerySchema = z.object({
  q: z.string().trim().min(2).max(160),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
});

export async function searchPlacesEndpoint(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = searchQuerySchema.parse(req.query);
    const near =
      parsed.lat !== undefined && parsed.lon !== undefined
        ? { latitude: parsed.lat, longitude: parsed.lon }
        : undefined;
    const data = await searchMaharashtraPlaces(parsed.q, near);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
