import {
  createFace,
  EXPRESSION_NAMES,
  MOUTH_SHAPE_NAMES,
  EYE_STATE_NAMES,
  FACE_API_SCHEMA,
  createCommandDispatcher,
} from '../src/index.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function runTests() {
  const results = [];
  const assert = (name, cond, detail = '') => {
    results.push({ name, passed: Boolean(cond), detail: cond ? '' : detail });
  };

  const stage = document.getElementById('test-stage');
  const face = createFace(stage, { idle: false, expression: 'neutral' });
  const eventsSeen = {
    blink: 0,
    expressionChange: 0,
    animationStart: 0,
    animationComplete: 0,
    stateChange: 0,
    talkStart: 0,
    talkStop: 0,
    sleep: 0,
    wake: 0,
    warning: 0,
  };

  for (const evt of Object.keys(eventsSeen)) {
    face.on(evt, () => {
      eventsSeen[evt] += 1;
    });
  }

  // 1. Custom emit / on / once / off
  let customCount = 0;
  let onceCount = 0;
  const customHandler = (d) => { customCount += d.n; };
  face.on('customPing', customHandler);
  face.once('customOnce', () => { onceCount += 1; });
  face.emit('customPing', { n: 2 });
  face.off('customPing', customHandler);
  face.emit('customPing', { n: 5 });
  face.emit('customOnce', {});
  face.emit('customOnce', {});
  assert('EventEmitter on/off/once/emit', customCount === 2 && onceCount === 1, `custom=${customCount}, once=${onceCount}`);

  // 2. Blink & BlinkBoth
  const blinkRes = await face.blink({ duration: 90 });
  const winkLeftRes = await face.blink({ eye: 'left', duration: 80 });
  const blinkBothRes = await face.blinkBoth({ duration: 80 });
  assert(
    'Blink & BlinkBoth resolve cleanly',
    blinkRes.completed && winkLeftRes.completed && blinkBothRes.completed && eventsSeen.blink >= 3,
    JSON.stringify({ blinkRes, winkLeftRes, blinkBothRes, blinks: eventsSeen.blink })
  );

  // 3. All expressions & transition interruption
  const pSlow = face.expression('sad', { duration: 400 });
  await wait(25);
  const pFast = face.expression('surprised', { duration: 60 });
  const [slowRes, fastRes] = await Promise.all([pSlow, pFast]);
  assert(
    'Animation interruption cancels cleanly without conflict',
    slowRes.interrupted === true && slowRes.completed === false && fastRes.completed === true,
    JSON.stringify({ slowRes, fastRes })
  );

  let allExprOk = true;
  for (const expr of EXPRESSION_NAMES) {
    const r = await face.expression(expr, { duration: 45 });
    if (!r.completed || face.getState().expression !== expr) {
      allExprOk = false;
    }
  }
  assert('All 7 expression presets transition cleanly', allExprOk, face.getState().expression);

  // 4. Composability: expression + lookAt + setMouthOpen + per-eye setEyes
  await face.expression('happy', { duration: 40 });
  face.lookAt(0.5, -0.3, { duration: 30 });
  face.setMouthOpen(0.55, { duration: 30 });
  face.setEyes({ left: 'closed' }, { duration: 30 });
  await wait(70);
  const comp = face.getState();
  await face.expression('sad', { duration: 40 });
  face.setEyes({ left: 'closed' }, { duration: 30 });
  await wait(60);
  const compSad = face.getState();
  assert(
    'Expressions compose cleanly with gaze, mouthOpen, and per-eye controls',
    comp.expression === 'happy' &&
      Math.abs(comp.gaze.x - 0.5) < 0.01 &&
      Math.abs(comp.gaze.y + 0.3) < 0.01 &&
      Math.abs(comp.mouthOpen - 0.55) < 0.01 &&
      comp.leftEye.openness === 0 &&
      comp.rightEye.arch === -16 &&
      compSad.leftEye.openness === 0 &&
      compSad.rightEye.openness > 0.5,
    JSON.stringify({ comp, compSad })
  );

  // 4b. Smooth eye curvature check: verify angry and sad eyes have smooth convex contours without inward dents
  await face.expression('angry', { duration: 0 });
  const angryEyeD = stage.querySelector('.neon-face-eye-left')?.getAttribute('d') || '';
  await face.expression('sad', { duration: 0 });
  const sadEyeD = stage.querySelector('.neon-face-eye-left')?.getAttribute('d') || '';

  const checkNoConcaveDent = (d) => {
    const tokens = d.trim().split(/\s+/);
    let cur = null, i = 0, concaveFound = false;
    while (i < tokens.length) {
      const cmd = tokens[i++];
      if (cmd === 'M') {
        const [x, y] = tokens[i++].split(',').map(Number);
        cur = { x, y };
      } else if (cmd === 'C') {
        const [p1x, p1y] = tokens[i++].split(',').map(Number);
        const [p2x, p2y] = tokens[i++].split(',').map(Number);
        const [x, y] = tokens[i++].split(',').map(Number);
        const p0 = cur, p1 = { x: p1x, y: p1y }, p2 = { x: p2x, y: p2y }, p3 = { x, y };
        for (let t = 0.05; t <= 0.95; t += 0.05) {
          const dx = 3*(1-t)**2 * (p1.x - p0.x) + 6*(1-t)*t * (p2.x - p1.x) + 3*t**2 * (p3.x - p2.x);
          const dy = 3*(1-t)**2 * (p1.y - p0.y) + 6*(1-t)*t * (p2.y - p1.y) + 3*t**2 * (p3.y - p2.y);
          const ddx = 6*(1-t) * (p2.x - 2*p1.x + p0.x) + 6*t * (p3.x - 2*p2.x + p1.x);
          const ddy = 6*(1-t) * (p2.y - 2*p1.y + p0.y) + 6*t * (p3.y - 2*p2.y + p1.y);
          const cross = dx * ddy - dy * ddx;
          if (cross / Math.hypot(dx, dy)**3 < -0.001) {
            concaveFound = true;
          }
        }
        cur = { x, y };
      }
    }
    return !concaveFound;
  };

  assert(
    'Angry and Sad eye paths are smooth without concave dents',
    checkNoConcaveDent(angryEyeD) && checkNoConcaveDent(sadEyeD),
    JSON.stringify({ angryOk: checkNoConcaveDent(angryEyeD), sadOk: checkNoConcaveDent(sadEyeD) })
  );

  // 5. Eye size & spacing + clamping
  face.setEyeSize(1.4, { duration: 20 });
  face.setEyeSpacing(1.25, { duration: 20 });
  await wait(50);
  const eyeGeom = face.getState();
  assert(
    'setEyeSize and setEyeSpacing update state',
    Math.abs(eyeGeom.eyeSize - 1.4) < 0.01 && Math.abs(eyeGeom.eyeSpacing - 1.25) < 0.01
  );

  face.lookAt(99, -99, { duration: 0 });
  face.setEyeSize(99, { duration: 0 });
  face.setEyeSpacing(-5, { duration: 0 });
  const clamped = face.getState();
  assert(
    'Out-of-range numeric parameters clamp safely',
    clamped.gaze.x === 1 && clamped.gaze.y === -1 && clamped.eyeSize === 2 && clamped.eyeSpacing === 0.5,
    JSON.stringify(clamped)
  );

  // 6. All mouth shapes & talk/stopTalking
  let allMouthOk = true;
  for (const shape of MOUTH_SHAPE_NAMES) {
    face.setMouth(shape, { duration: 15 });
    await wait(25);
    if (face.getState().mouthShape !== shape) allMouthOk = false;
  }
  face.setMouth('w', { duration: 0 });
  const wState = face.getState();
  const wPath = stage.querySelector('.neon-face-mouth')?.getAttribute('d') || '';
  const earLeftD = stage.querySelector('.neon-face-ear-left')?.getAttribute('d') || '';
  const earRightD = stage.querySelector('.neon-face-ear-right')?.getAttribute('d') || '';
  const whiskerLeftD = stage.querySelector('.neon-face-whisker-left')?.getAttribute('d') || '';
  const whiskerRightD = stage.querySelector('.neon-face-whisker-right')?.getAttribute('d') || '';
  assert(
    'All mouth shape presets apply cleanly (including cat w mouth, cat ears, and whiskers)',
    allMouthOk &&
      wState.mouthShape === 'w' &&
      wState.mouth.catness === 1 &&
      (wPath.match(/C /g) || []).length === 2 &&
      earLeftD.startsWith('M ') &&
      earRightD.startsWith('M ') &&
      (whiskerLeftD.match(/Q /g) || []).length === 3 &&
      (whiskerRightD.match(/Q /g) || []).length === 3,
    JSON.stringify({ allMouthOk, wState, wPath, earLeftD, earRightD, whiskerLeftD, whiskerRightD })
  );

  face.setWhiskers({ length: 1.15, droop: 0.25 }, { duration: 25 });
  await wait(45);
  const customWhiskerState = face.getState();
  const customWhiskerLeftD = stage.querySelector('.neon-face-whisker-left')?.getAttribute('d') || '';
  assert(
    'setWhiskers updates state and generates smooth curves',
    Math.abs(customWhiskerState.leftWhisker.length - 1.15) < 0.01 &&
      Math.abs(customWhiskerState.leftWhisker.droop - 0.25) < 0.01 &&
      customWhiskerLeftD.startsWith('M '),
    JSON.stringify(customWhiskerState.leftWhisker)
  );

  face.talk(0.75);
  await wait(120);
  const talkingState = face.getState();
  const mouthPathDuringTalk = stage.querySelector('.neon-face-mouth')?.getAttribute('d') || '';
  const tonguePathDuringTalk = stage.querySelector('.neon-face-tongue')?.getAttribute('d') || '';
  const tongueFillDuringTalk = stage.querySelector('.neon-face-tongue-fill')?.getAttribute('d') || '';
  face.stopTalking();
  await wait(220);
  const stoppedTalkState = face.getState();
  assert(
    'talk() and stopTalking() modulate mouth with cat-like opening and internal tongue',
    talkingState.talking === true &&
      ((mouthPathDuringTalk.match(/C /g) || []).length >= 3 || mouthPathDuringTalk.includes('Z')) &&
      tonguePathDuringTalk.startsWith('M ') &&
      tongueFillDuringTalk.endsWith('Z') &&
      stoppedTalkState.talking === false &&
      eventsSeen.talkStart >= 1 &&
      eventsSeen.talkStop >= 1,
    JSON.stringify({ talkingState, stoppedTalkState, mouthPathDuringTalk, tonguePathDuringTalk })
  );

  // 6b. Sleepy blep & tongue controls
  face.lookAt(0, 0, { duration: 0 });
  await wait(80);
  await face.expression('sleepy', { duration: 0 });
  const sleepyState = face.getState();
  const sleepyMouthD = stage.querySelector('.neon-face-mouth')?.getAttribute('d') || '';
  const sleepyTongueD = stage.querySelector('.neon-face-tongue')?.getAttribute('d') || '';
  const sleepyTongueFillD = stage.querySelector('.neon-face-tongue-fill')?.getAttribute('d') || '';
  const sleepyTongueLineD = stage.querySelector('.neon-face-tongue-line')?.getAttribute('d') || '';
  face.setMouth('open', { duration: 0 });
  face.setMouth('sleepy', { duration: 0 });
  const sleepyReapplied = face.getState();
  assert(
    'Sleepy expression and mouth keep closed w shape with tongue sticking out slightly',
    sleepyState.mouthOpen === 0 &&
      sleepyState.mouth.catness === 1 &&
      Math.abs(sleepyState.mouth.tongue - 0.3) < 0.001 &&
      sleepyReapplied.mouthOpen === 0 &&
      (sleepyMouthD.match(/C /g) || []).length === 2 &&
      !sleepyMouthD.includes('Z') &&
      sleepyTongueD.startsWith('M ') &&
      sleepyTongueFillD.endsWith('Z') &&
      sleepyTongueLineD.startsWith('M '),
    JSON.stringify({ sleepyState, sleepyMouthD, sleepyTongueD, sleepyTongueLineD, sleepyReapplied })
  );
  face.setMouth('w', { duration: 0 });

  // 7. Appearance: color, glow, glowRadius, scale
  face.setColor('#00f0ff');
  face.setGlow(0, { duration: 0 });
  const svg = stage.querySelector('.neon-face-svg');
  const noGlowFilter = svg.style.getPropertyValue('--face-glow-filter');
  face.setGlow(1.1, { duration: 0 });
  face.setGlowRadius(30, { duration: 0 });
  face.setScale(1.3, { duration: 0 });
  const activeFilter = svg.style.getPropertyValue('--face-glow-filter');
  const strokeVar = svg.style.getPropertyValue('--face-stroke-color');
  const tongueEl = stage.querySelector('.neon-face-tongue');
  const tongueStrokeColor = tongueEl ? getComputedStyle(tongueEl).stroke : '';
  const rootTransform = stage.querySelector('.neon-face-root')?.getAttribute('transform') || '';
  assert(
    'Appearance methods update CSS glow, color, SVG scale, and keep tongue pink',
    noGlowFilter === 'none' &&
      activeFilter.includes('drop-shadow') &&
      strokeVar === 'rgb(0, 240, 255)' &&
      tongueStrokeColor === 'rgb(255, 112, 166)' &&
      rootTransform.includes('scale(1.3000)'),
    JSON.stringify({ noGlowFilter, activeFilter, strokeVar, tongueStrokeColor, rootTransform })
  );

  // 8. Sleep, Wake, Idle, StopAnimation, Reset
  await face.expression('curious', { duration: 30 });
  await face.sleep({ duration: 50 });
  const asleep = face.getState();
  await face.wake({ duration: 50 });
  const awake = face.getState();
  assert(
    'sleep() and wake() preserve and restore pre-sleep expression',
    asleep.sleeping === true &&
      asleep.leftEye.openness === 0 &&
      awake.sleeping === false &&
      awake.expression === 'curious',
    JSON.stringify({ asleep, awake })
  );

  face.idle(false);
  await wait(320);
  const rAFStoppedWhenIdleOff = face._controller.animation._rafId === null;
  assert('No active rAF loop when idle is disabled and transitions complete', rAFStoppedWhenIdleOff);

  face.idle(true);
  await wait(80);
  face.stopAnimation();
  const afterStop = face.getState();
  assert(
    'stopAnimation() halts idle and leaves rAF stopped',
    afterStop.idle === false && face._controller.animation._rafId === null
  );

  face.reset({ immediate: true });
  const resetState = face.getState();
  assert(
    'reset({ immediate: true }) restores default state',
    resetState.expression === 'neutral' &&
      resetState.color === '#ffffff' &&
      resetState.scale === 1 &&
      resetState.gaze.x === 0 &&
      resetState.gaze.y === 0
  );

  // 9. Invalid input handling
  const prevWarnCount = eventsSeen.warning;
  face.expression('nonexistent_mood');
  face.setEyes('invalid_eye_mode');
  face.setMouth('invalid_mouth');
  face.lookAt(NaN, 'bad');
  face.setMouthOpen('nan');
  face.setColor('not_a_real_color_xyz');
  face.setScale(NaN);
  face.setGlow(Infinity);
  face.setGlowRadius(-Infinity);
  face.idle('yes');
  face.on('blink', 'not_a_function');

  const paths = Array.from(stage.querySelectorAll('path')).map((p) => p.getAttribute('d') || '');
  const hasNaNInSvg = paths.some((d) => d.includes('NaN') || d.includes('undefined'));
  assert(
    'Invalid inputs warn gracefully without corrupting state or SVG',
    eventsSeen.warning >= prevWarnCount + 9 && !hasNaNInSvg && face.getState().expression === 'neutral',
    JSON.stringify({ warnings: eventsSeen.warning - prevWarnCount, hasNaNInSvg })
  );

  // 10. showText(msg, duration, color, speak)
  const skippedEmpty = await face.showText('');
  const skippedNull = await face.showText(null);
  const textEl = stage.querySelector('.neon-face-text');
  assert(
    'showText skips empty or missing messages',
    skippedEmpty.shown === false && skippedNull.shown === false && textEl?.hidden === true
  );

  face.setColor('#ff2e93');
  const pText1 = face.showText('Hello world', 120);
  await wait(35);
  const midShow = {
    visible: textEl && !textEl.hidden,
    content: textEl?.textContent,
    color: textEl?.style.color,
    talking: face.getState().talking,
  };
  const textRes1 = await pText1;
  await wait(25);
  const afterShow = {
    hidden: textEl?.hidden,
    talking: face.getState().talking,
  };

  const pText2 = face.showText('Quiet cyan', 90, '#00f0ff', false);
  await wait(25);
  const textWrap = stage.querySelector('.neon-face-text-wrap');
  const silentMid = {
    content: textEl?.textContent,
    color: textEl?.style.color,
    talking: face.getState().talking,
    wrapVisible: Boolean(textWrap && !textWrap.hidden),
    isSpeakingClass: Boolean(textWrap?.classList.contains('is-speaking')),
    isNonEnglishClass: Boolean(textEl?.classList.contains('is-non-english')),
    fontFamily: textEl ? getComputedStyle(textEl).fontFamily : '',
  };
  await pText2;

  const pText3 = face.showText('你好世界', 90, '#ffffff', false);
  await wait(25);
  const nonEnglishMid = {
    content: textEl?.textContent,
    isNonEnglishClass: Boolean(textEl?.classList.contains('is-non-english')),
    fontFamily: textEl ? getComputedStyle(textEl).fontFamily : '',
  };
  await pText3;

  face.reset({ immediate: true });
  assert(
    'showText displays fancy HUD caption with monospace for English and Noto Sans for non-English',
    midShow.visible &&
      midShow.content === 'Hello world' &&
      midShow.color === 'rgb(255, 46, 147)' &&
      midShow.talking === true &&
      textRes1.shown === true &&
      afterShow.hidden === true &&
      afterShow.talking === false &&
      silentMid.content === 'Quiet cyan' &&
      silentMid.color === 'rgb(0, 240, 255)' &&
      silentMid.talking === false &&
      silentMid.wrapVisible === true &&
      silentMid.isSpeakingClass === false &&
      silentMid.isNonEnglishClass === false &&
      /mono|consolas|cascadia|fira|jetbrains/i.test(silentMid.fontFamily) &&
      nonEnglishMid.content === '你好世界' &&
      nonEnglishMid.isNonEnglishClass === true &&
      /noto sans/i.test(nonEnglishMid.fontFamily),
    JSON.stringify({ midShow, textRes1, afterShow, silentMid, nonEnglishMid })
  );

  // 11. Schema & CommandDispatcher validation/execution
  const schemaExprEnum = FACE_API_SCHEMA.definitions.expressionName.enum;
  const schemaMouthEnum = FACE_API_SCHEMA.definitions.mouthShapeName.enum;
  const schemaEyeEnum = FACE_API_SCHEMA.definitions.eyeStateName.enum;
  const allActionsExist = Object.entries(FACE_API_SCHEMA.actions).every(
    ([name, spec]) => typeof face[spec.method || name] === 'function'
  );
  assert(
    'API schema aligns with Face methods, presets, and default port 5432',
    FACE_API_SCHEMA.defaultPort === 5432 &&
      allActionsExist &&
      EXPRESSION_NAMES.every((n) => schemaExprEnum.includes(n)) &&
      MOUTH_SHAPE_NAMES.every((n) => schemaMouthEnum.includes(n)) &&
      EYE_STATE_NAMES.every((n) => schemaEyeEnum.includes(n)),
    JSON.stringify({ defaultPort: FACE_API_SCHEMA.defaultPort, allActionsExist })
  );

  const dispatcher = createCommandDispatcher(face);
  const dExpr = await dispatcher.executeAction('expression', { name: 'happy', options: { duration: 30 } });
  const dLook = await dispatcher.executeAction('lookAt', { x: 0.4, y: -0.2, options: { duration: 0 } });
  const dBlinkSpread = await dispatcher.executeAction('blink', { eye: 'left', duration: 65 });
  const dWhisker = await dispatcher.executeAction('setWhiskers', { shape: { length: 1.1, droop: 0.1 } });
  const dTongue = await dispatcher.executeAction('setMouth', { shape: { tongue: 0.5 }, options: { duration: 0 } });
  const dPositional = await dispatcher.executeAction('setColor', ['#00ffa3']);
  const dBatch = await dispatcher.executeBatch({
    mode: 'sequence',
    steps: [
      { action: 'showText', params: { msg: 'Schema OK', duration: 70, speak: false } },
      { action: 'reset', params: { immediate: true, idle: false } },
    ],
  });
  const dInvalidUnknown = await dispatcher.executeAction('__proto__', {});
  const dInvalidRange = await dispatcher.executeAction('lookAt', { x: 5, y: 0 });
  const dInvalidEnum = await dispatcher.executeAction('expression', { name: 'not_an_expr' });
  const dInvalidColor = await dispatcher.executeAction('setColor', { color: 'not_a_real_color_xyz' });

  assert(
    'CommandDispatcher executes valid actions/batches and rejects invalid payloads',
    dExpr.statusCode === 200 &&
      dExpr.body.state.expression === 'happy' &&
      dLook.statusCode === 200 &&
      Math.abs(dLook.body.state.gaze.x - 0.4) < 0.01 &&
      dBlinkSpread.statusCode === 200 &&
      dBlinkSpread.body.result.completed === true &&
      dWhisker.statusCode === 200 &&
      dTongue.statusCode === 200 &&
      dTongue.body.state.mouth.tongue === 0.5 &&
      dPositional.statusCode === 200 &&
      dPositional.body.state.color === '#00ffa3' &&
      dBatch.statusCode === 200 &&
      dBatch.body.state.expression === 'neutral' &&
      dInvalidUnknown.statusCode === 404 &&
      dInvalidRange.statusCode === 400 &&
      dInvalidEnum.statusCode === 400 &&
      dInvalidColor.statusCode === 400,
    JSON.stringify({
      dExpr: dExpr.statusCode,
      dLook: dLook.statusCode,
      dBlinkSpread: dBlinkSpread.statusCode,
      dPositional: dPositional.statusCode,
      dBatch: dBatch.statusCode,
      dInvalidUnknown: dInvalidUnknown.statusCode,
      dInvalidRange: dInvalidRange.statusCode,
      dInvalidEnum: dInvalidEnum.statusCode,
      dInvalidColor: dInvalidColor.statusCode,
    })
  );

  // 12. Events coverage & cleanup
  assert(
    'Core lifecycle events fired',
    eventsSeen.blink > 0 &&
      eventsSeen.expressionChange > 0 &&
      eventsSeen.animationStart > 0 &&
      eventsSeen.animationComplete > 0 &&
      eventsSeen.stateChange > 0,
    JSON.stringify(eventsSeen)
  );

  face.destroy();
  const stageCleaned = stage.children.length === 0;
  assert('destroy() cleans up DOM and listeners', stageCleaned);

  const passedCount = results.filter((r) => r.passed).length;
  const summary = {
    total: results.length,
    passed: passedCount,
    failed: results.length - passedCount,
    results,
  };

  window.__TEST_REPORT__ = summary;
  document.getElementById('results').textContent = JSON.stringify(summary, null, 2);
}

runTests();
