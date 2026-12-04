// Quiz view: one engine-generated question at a time.

import { makeQuestion } from '../edu/quiz.js';

export function createQuiz(root, model, conditions, { onTry, onTopic }) {
  let q = null;
  let score = { right: 0, total: 0 };

  function render(answered = null) {
    root.innerHTML = `
      <header class="quiz-head"><h2>Quiz</h2><span class="quiz-score">${score.right} / ${score.total}</span></header>
      <p class="quiz-prompt">${q.prompt}</p>
      <div class="quiz-options" role="group" aria-label="Answers">
        ${q.options
          .map((o, i) => {
            let c = '';
            if (answered != null) c = i === q.answer ? 'is-right' : i === answered ? 'is-wrong' : '';
            return `<button class="quiz-option ${c}" data-i="${i}" ${answered != null ? 'disabled' : ''}>${o}</button>`;
          })
          .join('')}
      </div>
      ${
        answered != null
          ? `<div class="quiz-explain ${answered === q.answer ? 'is-right' : 'is-wrong'}" role="status">
              <strong>${answered === q.answer ? 'Correct.' : 'Not quite.'}</strong> ${q.explain}
            </div>`
          : ''
      }
      <div class="quiz-actions">
        <button class="btn" data-act="try">Load it in the simulator</button>
        <button class="btn btn-ghost" data-act="topic">Read the note</button>
        <button class="btn btn-primary" data-act="next">${answered != null ? 'Next question' : 'Skip'}</button>
      </div>`;
    root.querySelectorAll('.quiz-option').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.i);
        score.total += 1;
        if (i === q.answer) score.right += 1;
        render(i);
      }),
    );
    root.querySelector('[data-act="try"]').addEventListener('click', () => onTry(q.condition));
    root.querySelector('[data-act="topic"]').addEventListener('click', () => onTopic(q.topic));
    root.querySelector('[data-act="next"]').addEventListener('click', next);
  }

  function next() {
    q = makeQuestion(model, conditions);
    render();
    root.querySelector('.quiz-option')?.focus();
  }

  return {
    ensure() {
      if (!q) next();
    },
    reset() {
      score = { right: 0, total: 0 };
      next();
    },
  };
}
