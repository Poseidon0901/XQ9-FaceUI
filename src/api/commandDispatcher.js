import FACE_API_SCHEMA from './faceApiSchema.json' with { type: 'json' };

export { FACE_API_SCHEMA };

const hasOwn = Object.prototype.hasOwnProperty;

function isPlainObject(val) {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function resolveSchemaNode(node, rootSchema) {
  if (!node || typeof node !== 'object') return node;
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/definitions/')) {
    const defName = node.$ref.slice('#/definitions/'.length);
    return rootSchema.definitions?.[defName] || node;
  }
  return node;
}

/**
 * Validate a value against a JSON-schema-subset node and collect human-readable errors.
 * @param {*} value
 * @param {object} rawNode
 * @param {object} rootSchema
 * @param {string} path
 * @param {string[]} errors
 */
function validateValue(value, rawNode, rootSchema, path, errors) {
  const node = resolveSchemaNode(rawNode, rootSchema);
  if (!node) return;

  if (Array.isArray(node.oneOf)) {
    const matched = node.oneOf.some((branch) => {
      const branchErrors = [];
      validateValue(value, branch, rootSchema, path, branchErrors);
      return branchErrors.length === 0;
    });
    if (!matched) {
      errors.push(`${path} does not match any allowed type/format.`);
    }
    return;
  }

  if (node.type === 'string') {
    if (typeof value !== 'string') {
      errors.push(`${path} must be a string.`);
      return;
    }
    if (node.nonBlank && !value.trim()) {
      errors.push(`${path} must be a non-empty string.`);
      return;
    }
    if (typeof node.minLength === 'number' && value.length < node.minLength) {
      errors.push(`${path} must have length >= ${node.minLength}.`);
      return;
    }
    if (Array.isArray(node.enum)) {
      const normalized = node.caseInsensitive ? value.trim().toLowerCase() : value;
      const valid = node.enum.some((opt) =>
        node.caseInsensitive ? String(opt).toLowerCase() === normalized : opt === normalized
      );
      if (!valid) {
        errors.push(`${path} must be one of: ${node.enum.join(', ')}.`);
      }
    }
    return;
  }

  if (node.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`${path} must be a finite number.`);
      return;
    }
    if (typeof node.minimum === 'number' && value < node.minimum) {
      errors.push(`${path} must be >= ${node.minimum}.`);
    }
    if (typeof node.maximum === 'number' && value > node.maximum) {
      errors.push(`${path} must be <= ${node.maximum}.`);
    }
    return;
  }

  if (node.type === 'boolean') {
    if (typeof value !== 'boolean') {
      errors.push(`${path} must be a boolean.`);
    }
    return;
  }

  if (node.type === 'object') {
    if (!isPlainObject(value)) {
      errors.push(`${path} must be a plain object.`);
      return;
    }

    const keys = Object.keys(value);
    if (typeof node.minProperties === 'number' && keys.length < node.minProperties) {
      errors.push(`${path} must contain at least ${node.minProperties} property.`);
      return;
    }

    const props = node.properties || {};
    if (node.additionalProperties === false) {
      for (const k of keys) {
        if (!hasOwn.call(props, k)) {
          errors.push(`${path}.${k} is not a recognized property.`);
        }
      }
    }

    for (const [k, propSchema] of Object.entries(props)) {
      if (hasOwn.call(value, k) && value[k] !== undefined) {
        validateValue(value[k], propSchema, rootSchema, `${path}.${k}`, errors);
      }
    }
  }
}

/**
 * Resolve & validate named or positional arguments against an action descriptor.
 * @param {string} actionName
 * @param {object} [payload]
 * @param {object} [schema]
 * @returns {{ ok: true, action: string, spec: object, args: any[] } | { ok: false, statusCode: number, error: string, details?: string[] }}
 */
export function resolveActionCall(actionName, payload = {}, schema = FACE_API_SCHEMA) {
  if (typeof actionName !== 'string' || !actionName.trim()) {
    return { ok: false, statusCode: 400, error: 'Action name must be a non-empty string.' };
  }

  const actions = schema.actions || {};
  if (!hasOwn.call(actions, actionName)) {
    return {
      ok: false,
      statusCode: 404,
      error: `Unknown action "${actionName}".`,
      details: [`Available actions: ${Object.keys(actions).join(', ')}`],
    };
  }

  const spec = actions[actionName];
  const params = Array.isArray(spec.params) ? spec.params : [];
  const errors = [];
  let args = [];

  if (Array.isArray(payload)) {
    if (payload.length > params.length) {
      errors.push(`Expected at most ${params.length} argument(s), received ${payload.length}.`);
    }
    args = params.map((param, idx) => {
      const val = idx < payload.length ? payload[idx] : undefined;
      if (val === undefined) {
        if (param.required) {
          errors.push(`Missing required parameter "${param.name}" (argument #${idx + 1}).`);
        }
        return param.default !== undefined ? param.default : undefined;
      }
      validateValue(val, param.schema, schema, param.name, errors);
      return val;
    });
  } else if (payload === undefined || payload === null) {
    for (const param of params) {
      if (param.required) {
        errors.push(`Missing required parameter "${param.name}".`);
      }
      args.push(param.default !== undefined ? param.default : undefined);
    }
  } else if (isPlainObject(payload)) {
    if (Array.isArray(payload.args)) {
      return resolveActionCall(actionName, payload.args, schema);
    }

    // For single-options actions (e.g. blink, sleep, wake, reset, configureBlink),
    // accept either `{ options: { ... } }` or a flat options object `{ eye: 'left' }`.
    let namedObj = payload;
    if (
      spec.spreadObject &&
      params.length === 1 &&
      !hasOwn.call(payload, params[0].name)
    ) {
      const keyCount = Object.keys(payload).length;
      if (keyCount > 0 || !params[0].required) {
        namedObj = keyCount > 0 ? { [params[0].name]: payload } : {};
      }
    }

    const allowedNames = new Set(params.map((p) => p.name));
    for (const key of Object.keys(namedObj)) {
      if (!allowedNames.has(key)) {
        errors.push(`Unknown parameter "${key}" for action "${actionName}".`);
      }
    }

    args = params.map((param) => {
      const val = hasOwn.call(namedObj, param.name) ? namedObj[param.name] : undefined;
      if (val === undefined) {
        if (param.required) {
          errors.push(`Missing required parameter "${param.name}".`);
        }
        return param.default !== undefined ? param.default : undefined;
      }
      validateValue(val, param.schema, schema, param.name, errors);
      return val;
    });
  } else {
    return {
      ok: false,
      statusCode: 400,
      error: 'Request payload must be a JSON object or argument array.',
    };
  }

  // Trim trailing undefined values so default JS parameters work naturally
  while (args.length > 0 && args[args.length - 1] === undefined) {
    args.pop();
  }

  if (errors.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: `Invalid parameters for "${actionName}".`,
      details: errors,
    };
  }

  return { ok: true, action: actionName, spec, args };
}

/**
 * Schema-driven command dispatcher that executes validated commands against a `Face` instance.
 */
export function createCommandDispatcher(face, schema = FACE_API_SCHEMA) {
  async function executeAction(actionName, payload = {}, { wait = true } = {}) {
    const resolved = resolveActionCall(actionName, payload, schema);
    if (!resolved.ok) {
      return {
        statusCode: resolved.statusCode,
        body: {
          ok: false,
          error: resolved.error,
          ...(resolved.details ? { details: resolved.details } : {}),
        },
      };
    }

    const methodName = resolved.spec.method || resolved.action;
    if (typeof face?.[methodName] !== 'function') {
      return {
        statusCode: 501,
        body: {
          ok: false,
          error: `Face method "${methodName}" is not implemented.`,
        },
      };
    }

    const warnings = [];
    const onWarning = (w) => {
      warnings.push(w);
    };
    face.on('warning', onWarning);

    let rawResult;
    try {
      rawResult = face[methodName](...resolved.args);
    } catch (err) {
      face.off('warning', onWarning);
      return {
        statusCode: 500,
        body: {
          ok: false,
          action: resolved.action,
          error: err?.message || String(err),
        },
      };
    }

    face.off('warning', onWarning);

    if (warnings.length > 0) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          action: resolved.action,
          error: warnings[0].message,
          details: warnings.map((w) => w.message),
        },
      };
    }

    let resultValue = rawResult;
    const isPromise = rawResult && typeof rawResult.then === 'function';
    if (isPromise) {
      if (wait) {
        resultValue = await rawResult;
      } else {
        rawResult.catch(() => {});
        resultValue = { started: true, async: true };
      }
    } else if (rawResult === face) {
      resultValue = null;
    }

    return {
      statusCode: 200,
      body: {
        ok: true,
        action: resolved.action,
        method: methodName,
        ...(resultValue !== undefined && resultValue !== null ? { result: resultValue } : {}),
        state: face.getState(),
      },
    };
  }

  async function executeBatch(batchPayload = {}) {
    if (!isPlainObject(batchPayload) || !Array.isArray(batchPayload.steps) || batchPayload.steps.length === 0) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          error: 'Batch payload must include a non-empty "steps" array.',
        },
      };
    }

    const mode = batchPayload.mode === 'parallel' ? 'parallel' : 'sequence';
    const stopOnError = batchPayload.stopOnError !== false;

    // Validate all steps before executing any
    const validationErrors = [];
    batchPayload.steps.forEach((step, idx) => {
      if (!isPlainObject(step)) {
        validationErrors.push(`steps[${idx}] must be an object.`);
        return;
      }
      const stepInput = step.args !== undefined ? step.args : step.params;
      const check = resolveActionCall(step.action, stepInput, schema);
      if (!check.ok) {
        validationErrors.push(`steps[${idx}] (${step.action}): ${check.error}`);
      }
    });

    if (validationErrors.length > 0) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          error: 'Batch validation failed.',
          details: validationErrors,
        },
      };
    }

    const runStep = (step) => {
      const stepInput = step.args !== undefined ? step.args : step.params;
      const waitStep = step.wait !== undefined ? Boolean(step.wait) : true;
      return executeAction(step.action, stepInput, { wait: waitStep });
    };

    const results = [];
    if (mode === 'parallel') {
      const settled = await Promise.all(batchPayload.steps.map(runStep));
      results.push(...settled);
    } else {
      for (const step of batchPayload.steps) {
        const res = await runStep(step);
        results.push(res);
        if (stopOnError && !res.body.ok) {
          break;
        }
      }
    }

    const allOk = results.every((r) => r.body.ok);
    return {
      statusCode: allOk ? 200 : 207,
      body: {
        ok: allOk,
        mode,
        results: results.map((r) => r.body),
        state: face.getState(),
      },
    };
  }

  async function handleRequest(request) {
    if (!request || typeof request !== 'object') {
      return { statusCode: 400, body: { ok: false, error: 'Malformed dispatch request.' } };
    }
    if (request.type === 'batch') {
      return executeBatch(request.payload);
    }
    return executeAction(request.action, request.payload, {
      wait: request.wait !== false,
    });
  }

  return {
    schema,
    executeAction,
    executeBatch,
    handleRequest,
  };
}
