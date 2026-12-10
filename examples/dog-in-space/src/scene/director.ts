import { drawFrontDog } from "./dogs-front.ts";
import { drawSideDog, type SideGaitMode } from "./dogs-side.ts";
import {
  type CanvasCtx,
  FONTS,
  clamp01,
  drawSpacedText,
  easeInOutCubic,
  easeOutCubic,
  getAudioEnergy,
  invLerp,
  lerp,
  smoothstep,
  springOut,
} from "./math.ts";
import {
  drawAsteroid,
  drawComet,
  drawDottedPath,
  drawEarthWithDish,
  drawFiveOrSixStar,
  drawMarsWithProbe,
  drawMoonAndRover,
  drawSaturn,
  drawSolarOrbitSystem,
  drawSpaceBackdrop,
} from "./space-bodies.ts";
import {
  drawPawSparkle,
  drawRedRocket,
  drawSolarSatellite,
  drawSpaceShuttle,
  drawSputnik,
  drawTealRocket,
  drawUfoWithBeam,
} from "./space-craft.ts";

interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

function evaluateCamera(time: number): CameraState {
  if (time < 4.6) {
    const p = smoothstep(0.0, 4.6, time);
    return { x: lerp(600, 820, p), y: lerp(420, 480, p), zoom: lerp(1.08, 1.0, p) };
  }
  if (time < 6.0) {
    const p = easeInOutCubic(invLerp(4.6, 6.0, time));
    return { x: lerp(820, 1260, p), y: lerp(480, 620, p), zoom: lerp(1.0, 1.04, p) };
  }
  if (time < 10.0) {
    const p = smoothstep(6.0, 10.0, time);
    return { x: lerp(1260, 1340, p), y: lerp(620, 660, p), zoom: lerp(1.04, 1.02, p) };
  }
  if (time < 11.4) {
    const p = easeInOutCubic(invLerp(10.0, 11.4, time));
    return { x: lerp(1340, 1660, p), y: lerp(660, 1020, p), zoom: lerp(1.02, 1.04, p) };
  }
  if (time < 15.2) {
    const p = smoothstep(11.4, 15.2, time);
    return { x: lerp(1660, 1340, p), y: lerp(1020, 1080, p), zoom: lerp(1.04, 0.96, p) };
  }
  if (time < 16.9) {
    const p = easeInOutCubic(invLerp(15.2, 16.9, time));
    return { x: lerp(1340, 1260, p), y: lerp(1080, 810, p), zoom: lerp(0.96, 0.72, p) };
  }
  const settle = smoothstep(16.9, 20.0, time);
  return { x: 1260, y: lerp(810, 800, settle), zoom: lerp(0.72, 0.74, settle) };
}

function evaluateSideDog(time: number) {
  let x = 340;
  let y = 180;
  let dir: 1 | -1 = 1;
  let tilt = 0;
  let gaitMode: SideGaitMode = "trot";
  let gaitPhase = time * 2.4;
  let scale = 1.08;
  let squashX = 1;
  let squashY = 1;
  let earVelocity = 0;
  let lookX = 0.4;
  let lookY = -0.1;

  if (time < 2.55) {
    const p = smoothstep(0.1, 2.55, time);
    const angle = lerp(-0.18, 0.48, p);
    const r = 165 + 46;
    x = 340 + Math.sin(angle) * r;
    y = 390 - Math.cos(angle) * r;
    tilt = angle;
    gaitMode = "trot";
    gaitPhase = time * 2.7;
    lookX = 0.55;
  } else if (time < 3.6) {
    const p = invLerp(2.55, 3.6, time);
    x = lerp(438, 760, easeOutCubic(p));
    y = lerp(215, 385, p) - Math.sin(p * Math.PI) * 125;
    tilt = lerp(0.42, -0.18, p) - Math.cos(p * Math.PI) * 0.22;
    gaitMode = "bound";
    gaitPhase = p * 1.1;
    squashX = 1 + Math.sin(p * Math.PI) * 0.08;
    squashY = 1 - Math.sin(p * Math.PI) * 0.06;
    earVelocity = Math.cos(p * Math.PI) * -0.9;
  } else if (time < 5.15) {
    const p = smoothstep(3.6, 5.15, time);
    x = lerp(760, 1020, p);
    y = lerp(385, 515, p) + Math.sin(time * 3.1) * 18;
    tilt = lerp(-0.1, 0.14, p);
    gaitMode = "paddle";
    gaitPhase = time * 2.0;
  } else if (time < 8.4) {
    const p = smoothstep(5.15, 8.4, time);
    const ringTheta = lerp(Math.PI * 0.88, Math.PI * 0.1, p);
    const lx = Math.cos(ringTheta) * 282;
    const ly = Math.sin(ringTheta) * 76;
    const ringTilt = -0.34;
    x = 1260 + lx * Math.cos(ringTilt) - ly * Math.sin(ringTilt);
    y = 580 + lx * Math.sin(ringTilt) + ly * Math.cos(ringTilt) - 42;
    const landSquash = Math.exp(-Math.max(0, time - 5.15) * 7.5);
    squashX = 1 + landSquash * 0.16;
    squashY = 1 - landSquash * 0.14;
    tilt = ringTilt + Math.cos(ringTheta) * -0.16;
    gaitMode = p > 0.45 && p < 0.65 ? "bound" : "trot";
    gaitPhase = time * 2.8;
    lookX = 0.6;
  } else if (time < 11.2) {
    const p = easeInOutCubic(invLerp(8.4, 11.2, time));
    x = lerp(1510, 1340, p);
    y = lerp(470, 1010, p) - Math.sin(p * Math.PI) * 85;
    dir = -1;
    tilt = Math.sin(p * Math.PI) * -0.18;
    gaitMode = "paddle";
    gaitPhase = time * 2.2;
    lookX = -0.4;
  } else if (time < 15.2) {
    const p = smoothstep(11.2, 15.2, time);
    const a = lerp(0.1, Math.PI * 1.45, p);
    x = 980 + Math.cos(a) * 255;
    y = 1190 + Math.sin(a) * 125;
    dir = Math.sin(a) > 0 ? -1 : 1;
    gaitMode = p > 0.65 ? "bound" : "paddle";
    gaitPhase = time * 2.6;
    tilt = Math.cos(a) * 0.14;
  } else {
    const p = easeInOutCubic(invLerp(15.2, 16.25, time));
    x = lerp(1120, 1465, p);
    y = lerp(1080, 965, p) - Math.sin(p * Math.PI) * 55;
    dir = -1;
    scale = lerp(1.08, 1.54, smoothstep(15.2, 16.4, time));
    const hopT = invLerp(16.28, 16.95, time);
    if (hopT > 0 && hopT < 1) {
      const arc = Math.sin(hopT * Math.PI);
      y -= arc * 95;
      gaitMode = "bound";
      gaitPhase = hopT;
      squashX = 1 - arc * 0.08;
      squashY = 1 + arc * 0.1;
      earVelocity = -Math.cos(hopT * Math.PI) * 0.9;
    } else if (time >= 16.95) {
      const settle = Math.exp(-(time - 16.95) * 9);
      squashX = 1 + settle * 0.15;
      squashY = 1 - settle * 0.12;
      gaitMode = "idle";
      gaitPhase = 0;
      tilt = Math.sin(time * 2.5) * 0.03;
      lookX = 0.25;
      lookY = -0.12;
    } else {
      gaitMode = "bound";
      gaitPhase = time * 2.6;
    }
  }

  return { x, y, dir, tilt, gaitMode, gaitPhase, scale, squashX, squashY, earVelocity, lookX, lookY, tailSpeed: time >= 15.2 ? 14 : 10.5 };
}

function evaluateFrontDog(time: number) {
  if (time < 1.8) return null;
  let x = 910;
  let y = 520;
  let scale = 0.96;
  let rotation = 0;
  let waveLeft = 0;
  let waveRight = 0;
  let paddleAmount = 0;
  let headTilt = Math.sin(time * 1.5) * 0.06;
  let lookX = 0;
  let lookY = 0;
  let surprised = 0;
  let tailSpeed = 9;

  if (time < 5.0) {
    const p = easeOutCubic(invLerp(1.8, 3.3, time));
    x = lerp(1240, 910, p);
    y = lerp(690, 520, p) + Math.sin(time * 2.6) * 14;
    waveRight = smoothstep(2.8, 3.3, time) * (0.62 + 0.28 * Math.sin(time * 9));
    rotation = Math.sin(time * 1.9) * 0.07;
    lookX = 0.45;
    lookY = -0.35;
  } else if (time < 10.2) {
    x = 900 + Math.sin(time * 0.9) * 26;
    y = lerp(520, 615, easeInOutCubic(invLerp(5.0, 6.4, time))) + Math.cos(time * 2.3) * 16;
    paddleAmount = 1;
    rotation = Math.sin(time * 1.7) * 0.08;
    lookX = 0.65;
    lookY = time > 6.7 && time < 8.5 ? -0.55 : -0.1;
  } else if (time < 15.2) {
    const p = easeInOutCubic(invLerp(10.2, 11.4, time));
    x = lerp(900, 1910, p) + Math.sin(time * 2.8) * 10;
    const beamLift = smoothstep(10.8, 12.6, time) * (1 - smoothstep(13.4, 14.2, time));
    y = lerp(615, 1340, p) - beamLift * 62 + Math.sin(time * 3.4) * 10;
    paddleAmount = 1;
    waveLeft = beamLift * 0.28;
    waveRight = beamLift * 0.28;
    surprised = beamLift;
    headTilt = Math.sin(time * 2.4) * 0.14;
    lookY = -0.65 * beamLift;
    tailSpeed = 14;
  } else {
    const p = easeInOutCubic(invLerp(15.2, 16.5, time));
    x = lerp(1910, 1020, p);
    y = lerp(1280, 945, p) + Math.sin(time * 2.8) * 9;
    scale = lerp(0.96, 1.36, smoothstep(15.2, 16.5, time));
    waveLeft = smoothstep(16.6, 17.1, time) * (0.65 + 0.28 * Math.sin(time * 10));
    rotation = Math.sin(time * 2.0) * 0.04;
    lookX = 0.35;
    tailSpeed = 13.5;
  }

  return { x, y, scale, rotation, time, waveLeft, waveRight, paddleAmount, headTilt, lookX, lookY, surprised, tailSpeed, earBounce: Math.sin(time * 4.1) * 0.5 };
}

function drawWorldLayer(ctx: CanvasCtx, time: number, sparkleBoost: number): void {
  drawDottedPath(ctx, [[340, 220], [560, 120], [920, 190], [1260, 130], [1660, 150], [1980, 100]], time);
  drawDottedPath(ctx, [[450, 620], [720, 840], [1160, 960], [1660, 820], [2020, 740]], time);
  drawDottedPath(ctx, [[720, 1340], [1120, 1460], [1560, 1360], [1920, 1260]], time);

  const shuttleP = (time * 0.048) % 1;
  drawSpaceShuttle(ctx, lerp(1640, 620, shuttleP), lerp(115, 175, shuttleP) + Math.sin(time * 1.4) * 10, -0.06, 0.95);

  const roverAngle = lerp(-0.92, -0.52, smoothstep(0.0, 5.5, time));
  drawMoonAndRover(ctx, 340, 390, 165, roverAngle, time);

  drawSolarSatellite(ctx, 710, 930 + Math.sin(time * 1.2) * 10, -0.45 + Math.sin(time * 0.5) * 0.08, 0.95);
  drawSputnik(ctx, 1680, 1140 + Math.cos(time * 1.1) * 8, 0.25 + Math.sin(time * 0.4) * 0.06, 1.0);

  drawAsteroid(ctx, 610, 620, 40, time * 0.25);
  drawAsteroid(ctx, 1560, 425, 34, -time * 0.32);
  drawAsteroid(ctx, 1675, 340, 26, time * 0.4);

  drawSaturn(ctx, 1260, 580, 146, -0.34);
  drawMarsWithProbe(ctx, 2060, 425, 108);
  drawEarthWithDish(ctx, 2045, 765, 158);
  drawSolarOrbitSystem(ctx, 640, 1260, 1.05, time);

  if (time >= 1.2 && time <= 5.4) {
    const rp = invLerp(1.2, 5.4, time);
    drawRedRocket(ctx, lerp(690, 1740, easeInOutCubic(rp)), lerp(690, 80, rp) - Math.sin(rp * Math.PI) * 95, 0.84, 0.92, time);
  } else if (time >= 15.8) {
    const rp = invLerp(15.8, 20.0, time);
    drawRedRocket(ctx, lerp(1640, 2020, rp), lerp(310, 70, rp), 0.78, 0.85, time);
  }

  if (time >= 13.5) {
    const tp = easeInOutCubic(invLerp(13.5, 18.2, time));
    drawTealRocket(ctx, lerp(960, 910, tp), lerp(1540, 120, tp), -0.05, 0.95, time);
  }

  if (time >= 6.4 && time <= 8.8) {
    const cp = invLerp(6.4, 8.8, time);
    drawComet(ctx, lerp(1760, 940, cp), lerp(230, 560, cp), 2.75, 260, Math.sin(cp * Math.PI));
  }
  if (time >= 12.9 && time <= 15.1) {
    const cp = invLerp(12.9, 15.1, time);
    drawComet(ctx, lerp(1880, 1180, cp), lerp(1420, 980, cp), -2.58, 240, Math.sin(cp * Math.PI));
  }

  const ufoBeam = smoothstep(10.3, 10.9, time) * (1 - smoothstep(13.5, 14.1, time));
  drawUfoWithBeam(ctx, 1910 + Math.sin(time * 1.1) * 18, 1030 + Math.cos(time * 1.6) * 8, 1.15, time, ufoBeam);

  drawFiveOrSixStar(ctx, 1650, 690, 18 + sparkleBoost * 4, 8, 5, time * 0.4, "#ffd55a");
  drawFiveOrSixStar(ctx, 980, 940, 15 + sparkleBoost * 3, 6.5, 6, -time * 0.35, "#f8c644");
}

function drawTrailAndDogs(ctx: CanvasCtx, time: number): void {
  const sidePose = evaluateSideDog(time);
  const frontPose = evaluateFrontDog(time);

  for (let i = 1; i <= 5; i += 1) {
    const prevT = time - i * 0.13;
    if (prevT < 2.6 || (prevT > 5.1 && prevT < 8.4)) continue;
    const p = evaluateSideDog(prevT);
    const fade = (1 - i / 6) * 0.52 * (time > 16.5 ? 0 : 1);
    drawPawSparkle(ctx, p.x, p.y + 18, 12 - i * 1.2, fade, p.tilt);
  }

  if (frontPose) {
    drawFrontDog(ctx, { ...frontPose, glowColor: time >= 15.4 ? "rgba(130, 210, 255, 0.22)" : "rgba(130, 210, 255, 0.14)" });
  }
  drawSideDog(ctx, { ...sidePose, time, glowColor: time >= 15.4 ? "rgba(248, 198, 68, 0.2)" : "rgba(248, 198, 68, 0.12)" });
}

function drawScreenTitles(ctx: CanvasCtx, width: number, height: number, time: number): void {
  const openAlpha = smoothstep(0.45, 1.0, time) * (1 - smoothstep(2.9, 3.45, time));
  if (openAlpha > 0.01) {
    const sp = springOut(invLerp(0.45, 1.1, time), 10, 7);
    ctx.save();
    ctx.globalAlpha = openAlpha;
    const tx = width * 0.72;
    const ty = lerp(290, 260, sp);
    ctx.font = `700 18px ${FONTS.mono}`;
    ctx.fillStyle = "#7dd3fc";
    ctx.textBaseline = "middle";
    drawSpacedText(ctx, "2D COSMIC ADVENTURE", tx, ty - 42, 6, "center");
    ctx.font = `800 72px ${FONTS.display}`;
    ctx.fillStyle = "#fff4cf";
    ctx.shadowColor = "rgba(248, 198, 68, 0.35)";
    ctx.shadowBlur = 24;
    drawSpacedText(ctx, "PAWS IN SPACE", tx, ty + 14, 5, "center");
    ctx.restore();
  }

  const endAlpha = smoothstep(16.9, 17.55, time) * (1 - smoothstep(19.2, 19.85, time));
  if (endAlpha > 0.01) {
    const sp = springOut(invLerp(16.9, 17.6, time), 10, 7);
    ctx.save();
    ctx.globalAlpha = endAlpha;
    const cx = width * 0.5;
    const ty = lerp(955, 930, sp);
    ctx.font = `800 66px ${FONTS.display}`;
    ctx.fillStyle = "#fff6d6";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(248, 198, 68, 0.42)";
    ctx.shadowBlur = 26;
    drawSpacedText(ctx, "PAWS IN SPACE", cx, ty, 7, "center");
    ctx.shadowBlur = 0;
    ctx.font = `600 17px ${FONTS.mono}`;
    ctx.fillStyle = "#a5d8ff";
    drawSpacedText(ctx, "EXPLORING THE COSMOS TOGETHER", cx, ty + 52, 5.5, "center");
    ctx.restore();
  }

  const masterFade = smoothstep(0.0, 0.55, time) * (1 - smoothstep(19.15, 19.95, time));
  if (masterFade < 0.999) {
    ctx.save();
    ctx.fillStyle = `rgba(12, 19, 38, ${clamp01(1 - masterFade)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

export function drawSpaceDogsFrame(ctx: CanvasCtx, width: number, height: number, time: number): void {
  const { sparkle } = getAudioEnergy(time);
  const cam = evaluateCamera(time);
  drawSpaceBackdrop(ctx, width, height, cam.x, cam.y, time, sparkle);
  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  drawWorldLayer(ctx, time, sparkle);
  drawTrailAndDogs(ctx, time);
  ctx.restore();
  drawScreenTitles(ctx, width, height, time);
}
