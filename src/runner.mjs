import { AppError, shortId, sleep, timeStamp } from './util.mjs';
import { solveDemo, solveWithAI } from './solver.mjs';

class StopSignal extends Error {
  constructor() {
    super('stopped');
    this.name = 'StopSignal';
  }
}

const TERMINAL = new Set(['done', 'failed', 'skipped', 'saved']);

export function emptyRun() {
  return {
    id: null,
    status: 'idle',
    engine: 'demo',
    startedAt: null,
    endedAt: null,
    pausedAt: null,
    tasks: [],
    logs: [],
    awaiting: null,
    settings: null,
    stats: { total: 0, done: 0, saved: 0, failed: 0, skipped: 0, awaiting: 0, queued: 0, running: 0, progress: 0 },
  };
}

function taskFromWork(work) {
  return {
    id: work.id,
    workId: work.id,
    name: work.name,
    courseName: work.courseName,
    courseAccent: work.courseAccent || 'blue',
    kind: work.kind || 'quiz',
    typeLabel: work.typeLabel || '作业',
    questionCount: work.questionCount || 0,
    status: 'queued',
    stage: 'queued',
    progress: 0,
    answers: null,
    changedCount: 0,
    votes: 0,
    note: '',
    error: null,
    errorCode: null,
    hint: '',
    skipReason: '',
    startedAt: null,
    endedAt: null,
    submittedAt: null,
    source: work.source || 'demo',
  };
}

export class Runner {
  /**
   * handlers: {
   *   getConfig(): {config, secrets},
   *   getWork(id): Promise<work>,
   *   prepareWork(work): Promise<work with questions>,
   *   saveWork(work, {answers}): Promise,
   *   submitWork(work, {answers}): Promise,
   *   onDemoSubmitted(work, task): Promise,
   *   onPersist(run): void,
   *   loadRun(): run|null
   * }
   */
  constructor(handlers) {
    this.handlers = handlers;
    this.speed = Number(process.env.DEMO_SPEED || 1) || 1;
    this.decision = null;
    this.activePromise = null;
    this.run = this.restore(handlers.loadRun?.());
  }

  restore(saved) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.tasks)) return emptyRun();
    const run = { ...emptyRun(), ...saved };
    run.awaiting = null;
    run.stats = { ...emptyRun().stats };
    if (['running', 'paused', 'awaiting'].includes(run.status)) {
      run.status = 'stopped';
      run.endedAt = run.endedAt || new Date().toISOString();
      for (const task of run.tasks) {
        if (!TERMINAL.has(task.status)) {
          task.status = 'skipped';
          task.skipReason = '服务重启，上次运行已中断';
          task.progress = 100;
        }
      }
      if (run.logs?.length) {
        run.logs.push({ t: timeStamp(), level: 'warn', msg: '服务重启，上次未完成的运行已标记为中断。' });
      }
    }
    this.updateStats(run);
    return run;
  }

  getRun() {
    this.updateStats(this.run);
    return this.run;
  }

  isActive() {
    return ['running', 'paused', 'awaiting'].includes(this.run.status);
  }

  updateStats(run = this.run) {
    const stats = { total: 0, done: 0, saved: 0, failed: 0, skipped: 0, awaiting: 0, queued: 0, running: 0, progress: 0 };
    let sum = 0;
    for (const task of run.tasks) {
      stats.total++;
      if (task.status === 'done') stats.done++;
      else if (task.status === 'saved') stats.saved++;
      else if (task.status === 'failed') stats.failed++;
      else if (task.status === 'skipped') stats.skipped++;
      else if (task.status === 'awaiting') stats.awaiting++;
      else if (task.status === 'queued') stats.queued++;
      else if (task.status === 'running') stats.running++;
      sum += TERMINAL.has(task.status) ? 100 : Math.min(100, Math.max(0, Number(task.progress) || 0));
    }
    stats.progress = stats.total ? Math.round(sum / stats.total) : 0;
    run.stats = stats;
  }

  addLog(level, msg) {
    const logs = this.run.logs;
    logs.push({ t: timeStamp(), level, msg });
    if (logs.length > 400) logs.splice(0, logs.length - 400);
  }

  persist() {
    try { this.handlers.onPersist?.(JSON.parse(JSON.stringify(this.getRun()))); } catch (err) {
      console.error('[runner] persist', err?.message || err);
    }
  }

  async gate() {
    while (!this.run.stopRequested) {
      if (this.run.status === 'paused') {
        await sleep(140);
        continue;
      }
      if (this.run.status === 'running') return;
      await sleep(100);
    }
    throw new StopSignal();
  }

  async wait(ms) {
    const total = Math.max(0, Number(ms) || 0) * this.speed;
    let left = total;
    while (left > 0) {
      await this.gate();
      const step = Math.min(90, left);
      await sleep(step);
      left -= step;
    }
    await this.gate();
  }

  async start(workIds) {
    if (this.isActive()) {
      throw new AppError('已有任务正在运行，请等待结束或先停止', { code: 'RUN_ACTIVE', status: 409 });
    }
    const ids = [...new Set((workIds || []).map(String).filter(Boolean))];
    if (!ids.length) throw new AppError('请先选择要运行的作业', { code: 'NO_WORKS', status: 400 });
    if (ids.length > 60) throw new AppError('一次最多运行 60 项作业', { code: 'TOO_MANY_WORKS', status: 400 });

    const { config, secrets } = this.handlers.getConfig();
    const works = [];
    for (const id of ids) {
      const work = await this.handlers.getWork(id);
      if (!work) throw new AppError('选择的作业不存在，请刷新作业列表后再试', { code: 'WORK_NOT_FOUND', status: 404 });
      if (work.completed || /已完成|已批改|已批阅/.test(String(work.status || ''))) {
        throw new AppError(`「${work.name}」已经完成，无需再次运行`, { code: 'WORK_COMPLETED', status: 400 });
      }
      if (work.expired) {
        throw new AppError(`「${work.name}」已经截止，无法继续作答`, { code: 'WORK_EXPIRED', status: 400 });
      }
      works.push(work);
    }
    if (!config.chaoxing.demo && !secrets.apiKey) {
      throw new AppError('尚未配置 AI API Key', {
        code: 'NO_AI_KEY',
        status: 400,
        hint: '请先到「我的 → AI 引擎」填写 API Key；演示模式不需要 Key。',
      });
    }

    const run = emptyRun();
    run.id = shortId('run_');
    run.status = 'running';
    run.engine = config.chaoxing.demo ? 'demo' : 'real';
    run.startedAt = new Date().toISOString();
    run.tasks = works.map(taskFromWork);
    run.settings = {
      targetAccuracy: Number(config.run.targetAccuracy),
      highAccuracy: Boolean(config.run.highAccuracy),
      autoSubmit: Boolean(config.run.autoSubmit),
      confirmSubjective: Boolean(config.run.confirmSubjective),
      timeoutSec: Number(config.run.timeoutSec),
    };
    run.stopRequested = false;
    this.run = run;
    this.decision = null;
    run.awaiting = null;
    this.addLog('info', `开始运行，共 ${run.tasks.length} 项作业，目标正确率 ${run.settings.targetAccuracy}%${run.engine === 'demo' ? '（演示模式）' : ''}`);
    if (!run.settings.autoSubmit) this.addLog('info', '自动提交已关闭：每项作业会先保存作答，等你逐项确认提交');
    if (run.settings.highAccuracy && run.settings.targetAccuracy === 99) this.addLog('info', '高正确率：客观题将进行 3 次作答并取多数结果');
    this.updateStats(run);
    this.persist();
    this.activePromise = this.loop();
    return this.getRun();
  }

  async loop() {
    try {
      for (const task of this.run.tasks) {
        if (this.run.stopRequested) break;
        if (task.status !== 'queued') continue;
        try {
          await this.gate();
          await this.runTask(task);
        } catch (err) {
          if (err instanceof StopSignal) {
            if (!TERMINAL.has(task.status)) {
              task.status = 'skipped';
              task.stage = 'stopped';
              task.skipReason = '已停止';
              task.progress = 100;
              task.endedAt = new Date().toISOString();
            }
            break;
          }
          this.failTask(task, err);
        }
        this.updateStats();
        this.persist();
      }
    } catch (err) {
      console.error('[runner] loop fatal', err);
      this.addLog('error', `运行出现异常：${err?.message || err}`);
    } finally {
      for (const task of this.run.tasks) {
        if (task.status === 'queued') {
          task.status = 'skipped';
          task.stage = 'stopped';
          task.skipReason = this.run.stopRequested ? '队列已停止' : '未执行';
          task.progress = 100;
          task.endedAt = task.endedAt || new Date().toISOString();
        }
      }
      this.run.awaiting = null;
      const stopped = Boolean(this.run.stopRequested);
      this.run.status = stopped ? 'stopped' : 'done';
      this.run.endedAt = new Date().toISOString();
      this.updateStats();
      this.addLog(stopped ? 'warn' : 'ok', `运行${stopped ? '已停止' : '结束'}：共 ${this.run.stats.total} 项，提交 ${this.run.stats.done}，待提交 ${this.run.stats.saved}，失败 ${this.run.stats.failed}，跳过 ${this.run.stats.skipped}`);
      this.persist();
    }
  }

  async runTask(task) {
    const work = await this.handlers.getWork(task.workId);
    if (!work) throw new AppError('作业已不在列表中，可能作业列表已刷新', { code: 'WORK_NOT_FOUND' });
    task.status = 'running';
    task.startedAt = new Date().toISOString();
    task.stage = 'fetch';
    task.progress = 4;
    task.error = null;
    task.note = '';
    this.updateStats();
    this.addLog('info', `「${task.name}」开始取题…`);

    const prepared = await this.handlers.prepareWork(work);
    if (!prepared || !Array.isArray(prepared.questions) || !prepared.questions.length) {
      throw new AppError('没有取到题目，作业可能已截止、已完成或页面结构发生了变化', {
        code: 'NO_QUESTIONS',
        hint: '到学习通中确认作业状态，或刷新作业列表后重试。',
      });
    }
    task.questionCount = prepared.questions.length;
    task.kind = prepared.kind || task.kind;
    task.typeLabel = prepared.typeLabel || task.typeLabel;
    task.questions = (prepared.questions || []).map((q) => ({
      id: String(q.id || q.qid),
      type: q.type,
      typeName: q.typeName || '',
      stem: q.stem || '',
      options: (q.options || []).map((o) => ({ key: o.key, text: o.text })),
      blankCount: q.blankCount || 0,
    }));
    task.progress = 20;
    await this.gate();

    const runSettings = this.run.settings || {};
    task.stage = 'solve';
    task.progress = 26;
    this.updateStats();
    this.addLog('info', `「${task.name}」识别到 ${prepared.questions.length} 道题，开始解答…`);
    let result;
    if (prepared.source === 'demo') {
      await this.wait(520 + 120 * prepared.questions.length);
      result = await solveDemo({ work: prepared, run: runSettings, log: (msg, level = 'info') => this.addLog(level, `「${task.name}」${msg}`) });
    } else {
      const { config, secrets } = this.handlers.getConfig();
      result = await solveWithAI({
        work: prepared,
        ai: config.ai,
        run: runSettings,
        secrets,
        log: (msg, level = 'info') => this.addLog(level, `「${task.name}」${msg}`),
      });
    }
    task.answers = result.answers;
    task.changedCount = result.changedCount || 0;
    task.votes = result.votes || 1;
    task.note = result.note || '';
    task.progress = 46;
    this.updateStats();
    this.addLog('ok', `「${task.name}」解答完成${result.changedCount ? `，按目标正确率调整了 ${result.changedCount} 道客观题` : ''}`);
    if (result.conflicts?.length) this.addLog('warn', `「${task.name}」有 ${result.conflicts.length} 道题多次作答不一致，请核对`);
    await this.gate();

    if (result.needsMaterial) {
      throw new AppError(`缺少作答所需的信息：${result.note || '未能确定全部题目答案'}`, {
        code: 'NEEDS_MATERIAL',
        hint: '请补充题目材料后重试，或到学习通中手动作答。已解出的答案仍保留在题目详情里。',
      });
    }

    const hasSubjective = (task.answers || []).some((a) => ['short', 'other', 'attach'].includes(a.type) && !a.missing);
    if (runSettings.confirmSubjective && hasSubjective) {
      await this.wait(220);
      task.stage = 'review';
      task.progress = 54;
      const decision = await this.waitForDecision(task, 'subjective');
      if (decision === 'skip') {
        this.skipTask(task, '主观题已跳过');
        return;
      }
      await this.gate();
    }

    if (Number(runSettings.targetAccuracy) < 99 && task.changedCount > 0) {
      task.progress = 58;
      const decision = await this.waitForDecision(task, 'accuracy');
      if (decision === 'skip') {
        this.skipTask(task, '已取消非 99% 正确率的作答');
        return;
      }
      await this.gate();
    }

    task.stage = 'fill';
    task.progress = 68;
    this.updateStats();
    this.addLog('info', `「${task.name}」正在填写答案…`);
    if (prepared.source === 'demo') await this.wait(480);
    else await this.handlers.fillWork?.(prepared, { answers: task.answers });
    await this.gate();

    if (!runSettings.autoSubmit) {
      if (prepared.source === 'demo') await this.wait(360);
      else await this.handlers.saveWork(prepared, { answers: task.answers });
      task.status = 'saved';
      task.stage = 'saved';
      task.progress = 100;
      task.endedAt = new Date().toISOString();
      this.updateStats();
      this.addLog('ok', `「${task.name}」已保存作答，等待你确认提交`);
      return;
    }

    task.stage = 'submit';
    task.progress = 82;
    this.updateStats();
    this.addLog('info', `「${task.name}」正在提交…`);
    if (prepared.source === 'demo') await this.wait(620);
    else await this.handlers.submitWork(prepared, { answers: task.answers });
    await this.handlers.onSubmitted?.(prepared, task);
    task.status = 'done';
    task.stage = 'done';
    task.progress = 100;
    task.endedAt = new Date().toISOString();
    task.submittedAt = task.endedAt;
    this.updateStats();
    this.addLog('ok', `「${task.name}」提交成功`);
  }

  skipTask(task, reason) {
    task.status = 'skipped';
    task.stage = 'skipped';
    task.skipReason = reason;
    task.progress = 100;
    task.endedAt = new Date().toISOString();
    this.run.awaiting = null;
    this.run.status = 'running';
    this.addLog('warn', `「${task.name}」${reason}`);
    this.updateStats();
    this.persist();
  }

  failTask(task, err) {
    task.status = 'failed';
    task.stage = 'error';
    task.error = err?.message || '未知错误';
    task.errorCode = err?.code || 'TASK_FAILED';
    task.hint = err?.hint || '';
    task.endedAt = new Date().toISOString();
    task.endedAt = task.endedAt;
    this.updateStats();
    this.addLog('error', `「${task.name}」失败：${task.error}${task.hint ? `。${task.hint}` : ''}`);
  }

  async waitForDecision(task, kind) {
    task.status = 'awaiting';
    task.stage = 'review';
    this.run.awaiting = {
      taskId: task.id,
      workId: task.workId,
      kind,
      taskName: task.name,
      courseName: task.courseName,
      message: kind === 'subjective'
        ? '这项作业包含主观题，请核对答案后决定是否继续。'
        : `目标正确率 ${this.run.settings?.targetAccuracy}%，已调整 ${task.changedCount} 道客观题。请核对原答案与提交答案后再继续。`,
      changedCount: task.changedCount,
    };
    this.run.status = 'awaiting';
    this.updateStats();
    this.persist();
    this.addLog('warn', `「${task.name}」${kind === 'subjective' ? '包含主观题，等待你确认后继续' : '等待确认调整后的答案'}`);

    while (!this.run.stopRequested) {
      if (this.decision && this.decision.taskId === task.id) {
        const decision = this.decision.decision;
        this.decision = null;
        this.run.awaiting = null;
        this.run.status = 'running';
        task.status = 'running';
        task.stage = 'review';
        this.updateStats();
        this.addLog(decision === 'skip' ? 'warn' : 'info', decision === 'skip' ? `「${task.name}」已选择跳过` : `「${task.name}」已确认，继续执行`);
        return decision;
      }
      await sleep(120);
    }
    this.run.awaiting = null;
    throw new StopSignal();
  }

  pause() {
    if (this.run.status !== 'running') {
      throw new AppError('当前状态不能暂停', { code: 'BAD_STATE', status: 409 });
    }
    this.run.status = 'paused';
    this.run.pausedAt = new Date().toISOString();
    this.addLog('warn', '已暂停，当前步骤结束后会停住');
    this.updateStats();
    this.persist();
    return this.getRun();
  }

  resume() {
    if (this.run.status !== 'paused') {
      throw new AppError('当前没有暂停中的任务', { code: 'BAD_STATE', status: 409 });
    }
    this.run.status = 'running';
    this.run.pausedAt = null;
    this.addLog('info', '已继续运行');
    this.updateStats();
    this.persist();
    return this.getRun();
  }

  stop() {
    if (!this.isActive()) {
      throw new AppError('当前没有正在运行的队列', { code: 'BAD_STATE', status: 409 });
    }
    this.run.stopRequested = true;
    this.run.awaiting = null;
    if (this.run.status === 'paused' || this.run.status === 'awaiting') this.run.status = 'running';
    this.addLog('warn', '正在停止：会取消尚未开始的步骤');
    this.persist();
    return this.getRun();
  }

  async confirm(taskId, decision) {
    if (!['submit', 'skip'].includes(decision)) {
      throw new AppError('未知的确认操作', { code: 'BAD_DECISION', status: 400 });
    }
    const id = String(taskId || '');
    const task = this.run.tasks.find((t) => t.id === id);
    if (!task) throw new AppError('找不到这项作业', { code: 'TASK_NOT_FOUND', status: 404 });

    if (this.run.awaiting?.taskId === id && this.isActive()) {
      this.decision = { taskId: id, decision };
      this.run.awaiting = null;
      this.run.status = 'running';
      if (task.status === 'awaiting') {
        task.status = 'running';
        task.stage = 'review';
      }
      this.addLog(decision === 'skip' ? 'warn' : 'info', `收到确认：${decision === 'skip' ? '跳过' : '继续'}「${task.name}」`);
      this.updateStats();
      this.persist();
      return { mode: 'awaiting', run: this.getRun() };
    }

    if (task.status === 'saved') {
      if (this.isActive()) {
        throw new AppError('当前队列仍在运行，请等运行结束后再确认提交待提交作业', { code: 'RUN_ACTIVE', status: 409 });
      }
      if (decision === 'skip') {
        task.status = 'skipped';
        task.stage = 'skipped';
        task.skipReason = '已取消提交';
        task.progress = 100;
        this.addLog('warn', `「${task.name}」已取消提交`);
        this.updateStats();
        this.persist();
        return { mode: 'saved', run: this.getRun() };
      }
      const result = await this.submitSaved(task);
      return { mode: 'saved', run: result };
    }

    throw new AppError('这项作业当前不需要确认', { code: 'NO_PENDING_CONFIRMATION', status: 409 });
  }

  async submitSaved(task) {
    const work = await this.handlers.getWork(task.workId);
    if (!work) throw new AppError('作业已不在列表中，无法提交', { code: 'WORK_NOT_FOUND', status: 404 });
    const wasSaved = true;
    task.status = 'running';
    task.stage = 'submit';
    task.progress = 86;
    task.error = null;
    task.hint = '';
    this.updateStats();
    this.addLog('info', `「${task.name}」正在提交已保存的作答…`);
    try {
      const prepared = await this.handlers.prepareWork(work);
      // 队列结束后的手动提交不再经过 gate()（gate 只跟随运行中的队列状态）。
      if (prepared.source === 'demo') await sleep(Math.max(10, Math.round(520 * this.speed)));
      else await this.handlers.submitWork(prepared, { answers: task.answers || [] });
      await this.handlers.onSubmitted?.(prepared, task);
      task.status = 'done';
      task.stage = 'done';
      task.progress = 100;
      task.endedAt = new Date().toISOString();
      task.submittedAt = task.endedAt;
      this.addLog('ok', `「${task.name}」提交成功`);
    } catch (err) {
      task.status = wasSaved ? 'saved' : 'failed';
      task.stage = 'saved';
      task.error = `提交失败：${err?.message || err}`;
      task.errorCode = err?.code || 'SUBMIT_FAILED';
      task.hint = err?.hint || '答案已保留，请检查后在作业详情中重新确认提交。';
      this.addLog('error', `「${task.name}」${task.error}`);
    }
    this.updateStats();
    this.persist();
    return this.getRun();
  }

  reset() {
    if (this.isActive()) throw new AppError('运行中的队列不能清空', { code: 'RUN_ACTIVE', status: 409 });
    this.run = emptyRun();
    this.decision = null;
    this.persist();
    return this.run;
  }
}
