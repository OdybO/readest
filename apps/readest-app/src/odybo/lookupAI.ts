import { foreground, backgroundLookup } from './lookupPriority';
import type { CustomTranslator } from '@/types/translation';
import {
  loadSDK,
  createChatModel,
  stripReasoning,
} from '@/services/translators/custom/openaiCompatible';

export const modelWithSuffix = (model: string, suffix: string) =>
  model.trim().replace(/\((low|medium|high|xhigh|minimal|none|auto)\)$/i, '') +
  (suffix ? '(' + suffix + ')' : '');

export class LookupIssue extends Error {}

// Only fixed labels leave this function. SDK errors can contain headers, prompts and full responses.
export const describeFailure = (error: unknown) => {
  if (error instanceof LookupIssue) return error.message;
  const e = ((error as { lastError?: unknown })?.lastError ?? error) as {
    name?: string;
    message?: string;
    statusCode?: number;
    responseBody?: string;
    code?: string;
  };
  const msg = [typeof e === 'string' ? e : '', e?.message, e?.responseBody, e?.code].join(' ');
  const status = Number(e?.statusCode || msg.match(/Failed to fetch models: (\d{3})/)?.[1]);
  const http = status >= 100 && status <= 599 ? 'HTTP ' + status + ' · ' : '';
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /timed? ?out/i.test(msg))
    return '请求超时，请重试';
  if (status === 401 || /UNAUTHORIZED/i.test(msg)) return http + '认证失败，请检查 API 密钥';
  if (status === 403) return http + '无权限使用此服务或模型';
  if (status >= 500) return http + '服务异常，请稍后重试';
  if (status === 429) return http + '请求过多或额度不足，请稍后重试';
  if (
    /model[_ -]not[_ -]found|unknown (?:provider for )?model|model.{0,100}(?:does not exist|not found|not available)|模型不存在/i.test(
      msg,
    )
  )
    return http + 'model_not_found · 模型不可用，请刷新模型列表';
  if (status === 404) return http + '接口不存在，请检查基础地址和模型';
  if (http) return http + '请求失败，请检查接口地址、模型名和参数';
  if (/fetch|network|connection|ECONN|offline|failed to load/i.test(msg))
    return '无法连接，请检查网络和服务地址';
  return '调用失败，请检查服务和返回格式';
};

const recent: string[] = [];
export const diagnostics = () => recent.join('\n');
export const recordFailure = (
  phase: string,
  config: CustomTranslator,
  start: number,
  err: unknown,
) => {
  const message = describeFailure(err);
  const model = config.model?.replace(/(sk-|Bearer |https?:|[?&=]).*/i, '***').slice(0, 96);
  recent.unshift(
    [new Date().toLocaleTimeString(), phase, model, Date.now() - start + ' ms', message].join(
      ' · ',
    ),
  );
  recent.length = Math.min(5, recent.length);
  return message;
};

export const lookupWarning = (text: string) => {
  const field = (name: string) =>
    text.match(new RegExp('(?:^|\\n)\\s*【' + name + '】\\s*([^【\\s][^\\n]*)'))?.[1]?.trim();
  const usable = (v?: string) => !!v && !/^(无[。]?|没有)$/.test(v);
  if (usable(field('翻译'))) return '';
  if (!usable(field('这里的意思'))) return '未识别释义或翻译';
  if (!/^(?:[a-z]|无)/i.test(field('原形') ?? '')) return '未识别原形，未加入生词本';
  if (!usable(field('整句翻译'))) return '缺少整句翻译';
  return '';
};

type Piece = { type: string; error?: unknown; text?: string; finishReason?: string };
export async function readLookup(
  parts: AsyncIterable<Piece>,
  signal: AbortSignal,
  onText?: (value: string) => void,
) {
  let raw = '',
    thinking = false,
    finished = false;
  for await (const part of parts) {
    signal.throwIfAborted();
    if (part.type === 'error') throw part.error;
    if (part.type === 'abort') throw new LookupIssue('请求中断，请重试');
    if (part.type === 'reasoning-delta') thinking = true;
    if (part.type === 'text-delta') {
      raw += part.text ?? '';
      const value = stripReasoning(raw);
      if (value && !value.startsWith('<think>')) onText?.(value);
    }
    if (part.type === 'finish') {
      finished = part.finishReason === 'stop';
      if (part.finishReason === 'content-filter') throw new LookupIssue('服务未返回可显示的内容');
    }
  }
  signal.throwIfAborted();
  const answer = stripReasoning(raw);
  if (!answer || answer.startsWith('<think>'))
    throw new LookupIssue(
      thinking || raw.includes('<think>') ? '只有思考内容，没有正文' : '模型未返回正文，请重试',
    );
  if (!finished) throw new LookupIssue('回答中断或被截断，请重试');
  return answer;
}

export async function streamLookup(
  config: CustomTranslator,
  system: string,
  prompt: string,
  signal: AbortSignal,
  onText: (value: string) => void,
) {
  return foreground(async () => {
    const [{ streamText }] = await loadSDK();
    const model = await createChatModel(config);
    signal.throwIfAborted();
    const result = streamText({
      model,
      system,
      prompt,
      temperature: config.temperature ?? 0.2,
      maxRetries: 1,
      abortSignal: signal,
      onError: () => {
        /* fullStream handles errors without logging request data */
      },
    });
    return readLookup(result.fullStream, signal, onText);
  });
}

export async function batchLookup(
  config: CustomTranslator,
  system: string,
  prompt: string,
  signal: AbortSignal,
) {
  const [{ generateText }] = await loadSDK();
  const result = await backgroundLookup(signal, async () =>
    generateText({
      model: await createChatModel(config),
      system,
      prompt,
      temperature: config.temperature ?? 0.2,
      maxRetries: 1,
      abortSignal: signal,
    }),
  );
  signal.throwIfAborted();
  const answer = stripReasoning(result.text);
  if (!answer || answer.startsWith('<think>')) throw new LookupIssue('预读未返回正文');
  if (result.finishReason !== 'stop') throw new LookupIssue('预读回答被截断');
  return answer;
}
