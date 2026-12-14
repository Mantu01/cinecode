import { z } from "zod";

export const AirRigBoneSchema = z.object({
  name: z.string().min(1),
  parent: z.string().min(1).nullable(),
  length: z.number().nonnegative().finite(),
  angle: z.number().finite(),
  minAngle: z.number().finite().optional(),
  maxAngle: z.number().finite().optional(),
  offset: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  zIndex: z.number().finite().optional(),
}).strict();

export const AirCameraDofSchema = z.object({
  focusDepth: z.number().finite().optional(),
  aperture: z.number().nonnegative().finite().optional(),
  maxBlur: z.number().nonnegative().finite().optional(),
}).strict();
