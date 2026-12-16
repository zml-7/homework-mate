function opts(pairs) {
  return pairs.map(([key, text]) => ({ key, text }));
}

function q(id, type, typeName, stem, extra = {}) {
  return {
    id,
    qid: id,
    type,
    typeName,
    stem,
    options: extra.options || [],
    blankCount: extra.blankCount || 0,
    hasImage: Boolean(extra.hasImage),
    solution: extra.solution,
  };
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function buildDemoWorks(now = Date.now()) {
  const works = [
    {
      id: 'demo-math-01',
      courseId: 'demo-course-math',
      courseName: '高等数学（上）',
      courseAccent: 'blue',
      name: '第三章 导数与微分 · 单元测验',
      kind: 'quiz',
      typeLabel: '客观题',
      status: '未提交',
      dueAt: new Date(now + 2 * HOUR + 18 * MIN).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('dm101', 'single', '单选题', '设 f(x) = x³ − 3x，则 f′(1) =（ ）', {
          options: opts([['A', '−2'], ['B', '0'], ['C', '2'], ['D', '3']]),
          solution: {
            answer: 'B',
            explanation: 'f′(x) = 3x² − 3，代入 x = 1 得 f′(1) = 3 − 3 = 0，因此选 B。',
            confidence: 0.99,
          },
        }),
        q('dm102', 'multi', '多选题', '下列函数中，在 x = 0 处可导的有（ ）', {
          options: opts([['A', 'y = |x|'], ['B', 'y = x²'], ['C', 'y = sin x'], ['D', 'y = eˣ']]),
          solution: {
            answer: 'BCD',
            explanation: '|x| 在 x = 0 处左右导数分别为 −1 和 1，不可导；x²、sin x、eˣ 在 x = 0 处均可导，因此选 B、C、D。',
            confidence: 0.98,
          },
        }),
        q('dm103', 'judge', '判断题', '函数在某点可导，则它在该点一定连续。', {
          solution: {
            answer: '对',
            explanation: '可导必连续是导数定义的直接推论；连续不一定可导，例如 y = |x| 在 x = 0 处。',
            confidence: 0.99,
          },
        }),
        q('dm104', 'blank', '填空题', '极限 lim(x→0) sin 3x / x = ____。', {
          blankCount: 1,
          solution: {
            answer: ['3'],
            explanation: '利用重要极限 lim(x→0) sin(3x)/(3x) = 1，原式 = 3 · lim(x→0) sin(3x)/(3x) = 3。',
            confidence: 0.98,
          },
        }),
        q('dm105', 'single', '单选题', '曲线 y = x² 在点 (1, 1) 处的切线斜率为（ ）', {
          options: opts([['A', '1'], ['B', '2'], ['C', '1/2'], ['D', '4']]),
          solution: {
            answer: 'B',
            explanation: 'y′ = 2x，在 x = 1 处切线斜率 k = y′(1) = 2，因此选 B。',
            confidence: 0.99,
          },
        }),
      ],
    },
    {
      id: 'demo-math-02',
      courseId: 'demo-course-math',
      courseName: '高等数学（上）',
      courseAccent: 'blue',
      name: '第四章 不定积分 · 课后练习',
      kind: 'quiz',
      typeLabel: '客观题',
      status: '未提交',
      dueAt: new Date(now + 2 * DAY + 4 * HOUR).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('dm201', 'single', '单选题', '∫ 2x dx =（ ）', {
          options: opts([['A', 'x² + C'], ['B', '2x² + C'], ['C', 'x²'], ['D', '2 + C']]),
          solution: {
            answer: 'A',
            explanation: '因为 (x²)′ = 2x，所以 ∫ 2x dx = x² + C，选 A。',
            confidence: 0.99,
          },
        }),
        q('dm202', 'multi', '多选题', '下列积分计算正确的有（ ）', {
          options: opts([
            ['A', '∫₀¹ 1 dx = 1'],
            ['B', '∫₀¹ x dx = 1/2'],
            ['C', '∫ cos x dx = sin x + C'],
            ['D', '∫ eˣ dx = eˣ + C'],
          ]),
          solution: {
            answer: 'ABCD',
            explanation: '四项均符合基本积分公式与定积分计算：∫₀¹1 dx = 1，∫₀¹x dx = 1/2，∫cos x dx = sin x + C，∫eˣ dx = eˣ + C。',
            confidence: 0.98,
          },
        }),
        q('dm203', 'blank', '填空题', '若 ∫ f(x) dx = x² + C，则 f(x) = ____。', {
          blankCount: 1,
          solution: {
            answer: ['2x'],
            explanation: '对等式两边求导：f(x) = (x² + C)′ = 2x。',
            confidence: 0.98,
          },
        }),
        q('dm204', 'judge', '判断题', '不定积分的结果是一族函数，而不是一个函数。', {
          solution: {
            answer: '对',
            explanation: '不定积分的结果包含任意常数 C，表示一个函数族，因此说法正确。',
            confidence: 0.99,
          },
        }),
      ],
    },
    {
      id: 'demo-english-01',
      courseId: 'demo-course-english',
      courseName: '大学英语（二）',
      courseAccent: 'violet',
      name: 'Unit 5 Translation & Writing',
      kind: 'subjective',
      typeLabel: '主观题',
      status: '未提交',
      dueAt: new Date(now + 1 * DAY + 2 * HOUR).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('de101', 'short', '翻译题', '请将下面这句话翻译成英文：“教育不是灌满一桶水，而是点燃一把火。”', {
          solution: {
            answer: 'Education is not the filling of a pail, but the lighting of a fire.',
            explanation: '采用 “not... but...” 的并列结构；“灌满一桶水”译为 the filling of a pail，“点燃一把火”译为 the lighting of a fire，保持原句的比喻和节奏。',
            confidence: 0.94,
          },
        }),
        q('de102', 'short', '写作题', 'Write a short paragraph (80–100 words) on how AI tools can support college students’ learning. Give one benefit and one caution.', {
          solution: {
            answer: 'AI tools can support college students’ learning by offering instant feedback and personalized practice. For example, a student who struggles with calculus can ask an AI tutor to explain a concept step by step and then generate similar exercises for review. This makes help available at any time and allows learners to focus on their weak points. However, students should use AI as a study aid rather than a substitute for thinking. They need to check the accuracy of every answer, protect their personal data, and make sure the final work reflects their own understanding. Used thoughtfully, AI can make learning more efficient without replacing the effort that real learning requires.',
            explanation: '段落分为“好处 + 例子”和“提醒 + 建议”两部分，回应题目中的 benefit 与 caution 两个要求，词数约 105 词。',
            confidence: 0.9,
          },
        }),
      ],
    },
    {
      id: 'demo-english-02',
      courseId: 'demo-course-english',
      courseName: '大学英语（二）',
      courseAccent: 'violet',
      name: 'Reading Comprehension · Unit 5',
      kind: 'quiz',
      typeLabel: '客观题',
      status: '未提交',
      dueAt: new Date(now + 5 * HOUR + 35 * MIN).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('de201', 'single', '单选题', 'Choose the word closest in meaning to “abundant”.', {
          options: opts([['A', 'scarce'], ['B', 'plentiful'], ['C', 'fragile'], ['D', 'distant']]),
          solution: {
            answer: 'B',
            explanation: 'abundant 意为“丰富的、充足的”，与 plentiful 意思最接近；scarce 是其反义词。',
            confidence: 0.96,
          },
        }),
        q('de202', 'judge', '判断题', 'True or False: The past participle of “write” is “wrote”.', {
          solution: {
            answer: '错',
            explanation: 'write 的过去式是 wrote，过去分词是 written，因此该说法错误。',
            confidence: 0.99,
          },
        }),
        q('de203', 'blank', '填空题', 'Complete the sentence: She has lived here ____ 2018. (for / since)', {
          blankCount: 1,
          solution: {
            answer: ['since'],
            explanation: '2018 是过去的时间点，与现在完成时连用表示“自从……”，应填 since；for 后接时间段。',
            confidence: 0.97,
          },
        }),
      ],
    },
    {
      id: 'demo-history-01',
      courseId: 'demo-course-history',
      courseName: '中国近现代史纲要',
      courseAccent: 'amber',
      name: '专题二 思考题（简答）',
      kind: 'subjective',
      typeLabel: '主观题',
      status: '未提交',
      dueAt: new Date(now + 3 * DAY + 1 * HOUR).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('dh101', 'short', '简答题', '简述五四运动的历史意义。', {
          solution: {
            answer: '五四运动是中国近现代史上具有里程碑意义的重大事件。第一，它是一场彻底反帝反封建的伟大爱国革命运动，促进了马克思主义在中国的传播，为中国共产党的成立做了思想上和干部上的准备。第二，它标志着中国新民主主义革命的开端，工人阶级开始作为独立的政治力量登上历史舞台。第三，它推动了中国人民的觉醒和妇女解放、教育改革等社会进步潮流，孕育了以爱国、进步、民主、科学为主要内容的伟大五四精神。',
            explanation: '从性质、思想传播、阶级力量和革命阶段四个角度作答，最后点明五四精神，结构完整。',
            confidence: 0.91,
          },
        }),
        q('dh102', 'short', '论述题', '结合所学，谈谈你如何理解“五四精神”的当代价值。', {
          solution: {
            answer: '五四精神的核心是爱国、进步、民主、科学。在当代，爱国仍然是最深厚的情感底色，但今天的爱国更体现在把个人理想融入国家发展，在各自岗位上踏实学习、认真工作。进步意味着保持开放心态，勇于改革创新，不满足于现状；民主意味着尊重规则、理性表达、积极参与公共事务；科学意味着实事求是、追求真理，用知识和方法解决问题。对青年学生而言，传承五四精神，既要仰望星空，也要脚踏实地，把对国家和社会的责任感落实到日常学习和行动中。',
            explanation: '先概括五四精神的内涵，再分别从爱国、进步、民主、科学四个维度联系当代青年，结尾落到行动，避免空泛。',
            confidence: 0.88,
          },
        }),
      ],
    },
    {
      id: 'demo-history-02',
      courseId: 'demo-course-history',
      courseName: '中国近现代史纲要',
      courseAccent: 'amber',
      name: '第五章 章节测验',
      kind: 'quiz',
      typeLabel: '客观题',
      status: '已完成',
      dueAt: new Date(now - 1 * DAY).toISOString(),
      source: 'demo',
      completed: true,
      questions: [
        q('dh201', 'single', '单选题', '洋务运动的口号是（ ）', {
          options: opts([['A', '变法维新'], ['B', '自强、求富'], ['C', '民主与科学'], ['D', '实业救国']]),
          solution: {
            answer: 'B',
            explanation: '洋务运动以“自强”“求富”为口号，前期创办军事工业，后期创办民用企业。',
            confidence: 0.97,
          },
        }),
        q('dh202', 'single', '单选题', '中国近代史上第一个不平等条约是（ ）', {
          options: opts([['A', '《马关条约》'], ['B', '《南京条约》'], ['C', '《辛丑条约》'], ['D', '《北京条约》']]),
          solution: {
            answer: 'B',
            explanation: '1842 年鸦片战争后签订的中英《南京条约》是中国近代史上第一个不平等条约。',
            confidence: 0.99,
          },
        }),
        q('dh203', 'judge', '判断题', '辛亥革命推翻了清王朝的统治，结束了中国两千多年的君主专制制度。', {
          solution: {
            answer: '对',
            explanation: '辛亥革命推翻清王朝，结束君主专制制度，建立中华民国，这是其重要历史功绩。',
            confidence: 0.98,
          },
        }),
        q('dh204', 'blank', '填空题', '五四运动爆发于 ____ 年。', {
          blankCount: 1,
          solution: {
            answer: ['1919'],
            explanation: '1919 年 5 月 4 日，五四运动在北京爆发。',
            confidence: 0.99,
          },
        }),
      ],
    },
    {
      id: 'demo-cs-01',
      courseId: 'demo-course-cs',
      courseName: '计算机基础',
      courseAccent: 'green',
      name: 'Python 函数与模块 · 编程作业',
      kind: 'subjective',
      typeLabel: '编程题',
      status: '未提交',
      dueAt: new Date(now + 4 * DAY + 6 * HOUR).toISOString(),
      source: 'demo',
      completed: false,
      questions: [
        q('dc101', 'short', '编程题', '编写一个函数 is_prime(n)，判断正整数 n 是否为素数。要求：使用试除法，时间复杂度不超过 O(√n)，并简要说明思路。', {
          solution: {
            answer: '参考实现：\n\n```python\ndef is_prime(n: int) -> bool:\n    if n < 2:\n        return False\n    if n == 2:\n        return True\n    if n % 2 == 0:\n        return False\n    d = 3\n    while d * d <= n:\n        if n % d == 0:\n            return False\n        d += 2\n    return True\n```\n\n思路：小于 2 的数不是素数；2 是素数，其余偶数直接排除。对奇数只需检查不超过 √n 的奇数因子，若存在因子则 n 不是素数，否则是素数。循环最多执行约 √n / 2 次，因此时间复杂度为 O(√n)，空间复杂度为 O(1)。',
            explanation: '先处理边界情况，再用 d ≤ n / d 避免溢出；只枚举奇数可将常数减半。',
            confidence: 0.93,
          },
        }),
        q('dc102', 'short', '简答题', '简述 Python 中模块（module）与包（package）的区别，并各举一个使用场景。', {
          solution: {
            answer: '模块是一个以 .py 结尾的 Python 文件，里面可以定义函数、类和变量，例如把常用的日期处理函数写在 date_utils.py 中，其他脚本通过 import date_utils 复用。包是包含 __init__.py（命名空间包可省略）的目录，用来把多个相关模块组织成层级结构，例如一个 webapp 包下可以放 routes.py、models.py 和 utils.py。简言之，模块是单个代码文件，包是组织多个模块的目录；小型项目通常按模块拆分，功能较多时再用包进行分层管理。',
            explanation: '分别给出定义并举例，最后用一句话总结区别与选择依据。',
            confidence: 0.92,
          },
        }),
      ],
    },
  ];

  for (const work of works) {
    work.questionCount = work.questions.length;
  }
  return works;
}

export function publicQuestion(question) {
  return {
    id: question.id,
    qid: question.qid || question.id,
    type: question.type,
    typeName: question.typeName,
    stem: question.stem,
    options: question.options || [],
    blankCount: question.blankCount || 0,
    hasImage: Boolean(question.hasImage),
  };
}

export function publicWork(work, { withQuestions = true } = {}) {
  const out = { ...work };
  delete out.questions;
  delete out.solutions;
  if (withQuestions) {
    out.questionCount = work.questionCount ?? (work.questions || []).length;
    if (Array.isArray(work.questions) && work.questions.length) {
      out.questions = work.questions.map(publicQuestion);
    }
  }
  return out;
}
