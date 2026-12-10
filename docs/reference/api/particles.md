---
id: reference-api-particles
title: cinecode/particles
description: API exports for cinecode/particles.
kind: reference
contract:
  type: api
  target: ./particles
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/particles`

Import from `cinecode/particles` (36 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AttractionForceConfig` | interface | `AttractionForceConfig` |
| `BoxColliderConfig` | interface | `BoxColliderConfig` |
| `CircleColliderConfig` | interface | `CircleColliderConfig` |
| `CollisionContact` | interface | `CollisionContact` |
| `createParticleContext` | function | `(capacity?: number): ParticleContext` |
| `createRng` | function | `(seed: number): () => number` |
| `detectCollision` | function | `(particle: Particle, collider: ParticleCollider): Collisi...` |
| `EmitterConfig` | interface | `EmitterConfig` |
| `getParticleContext` | function | `(clip: object, frame: number): ParticleContext` |
| `GravityForceConfig` | interface | `GravityForceConfig` |
| `gravityVector` | function | `(physics: ParticlePhysicsConfig): ParticleVector` |
| `LineColliderConfig` | interface | `LineColliderConfig` |
| `MAX_PARTICLES` | const | `1000` |
| `Particle` | interface | `Particle` |
| `ParticleBounds` | interface | `ParticleBounds` |
| `ParticleCollider` | type | `ParticleCollider` |
| `ParticleContext` | interface | `ParticleContext` |
| `ParticleForce` | type | `ParticleForce` |
| `ParticlePhysicsConfig` | interface | `ParticlePhysicsConfig` |
| `ParticleRenderOptions` | interface | `ParticleRenderOptions` |
| `ParticleState` | interface | `ParticleState` |
| `ParticleVector` | interface | `ParticleVector` |
| `PolygonColliderConfig` | interface | `PolygonColliderConfig` |
| `renderParticles` | function | `(ctx: SKRSContext2D, state: ParticleState, blending: "add...` |
| `resolveBoundaryCollision` | function | `(particle: Particle, bounds: ParticleBounds, restitution?...` |
| `resolveCollisions` | function | `(particle: Particle, colliders: readonly ParticleCollider...` |
| `resolveEmitterConfig` | function | `(params: ParticleClip["params"] & { readonly physics?: Pa...` |
| `resolveParticleParticleCollisions` | function | `(particles: Particle[], count: number, options?: { readon...` |
| `SimulatedPath` | interface | `SimulatedPath` |
| `simulateParticlePath` | function | `(start: ParticleVector, velocity: ParticleVector, age: nu...` |
| `simulateParticles` | function | `(config: EmitterConfig, elapsed: number, bounds: { width:...` |
| `stepParticle` | function | `(particle: Particle, physics: ParticlePhysicsConfig, delt...` |
| `TurbulenceForceConfig` | interface | `TurbulenceForceConfig` |
| `updateParticleContext` | function | `(context: ParticleContext, elapsed: number, frame: number...` |
| `VortexForceConfig` | interface | `VortexForceConfig` |
| `WindForceConfig` | interface | `WindForceConfig` |
<!-- GENERATED:END -->
