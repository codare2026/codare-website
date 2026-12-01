// 靠港小測驗: one tap answers a question, shows right/wrong and the explanation.
// Answering every question (right or wrong) completes the port; stamp.js then stamps the passport.
(() => {
  document.querySelectorAll("[data-quiz]").forEach((quiz) => {
    const questions = [...quiz.querySelectorAll(".quiz-q")];
    const done = quiz.querySelector(".quiz-done");

    questions.forEach((q) => {
      const answer = parseInt(q.dataset.answer, 10);
      const options = [...q.querySelectorAll(".quiz-opt")];
      const result = q.querySelector(".quiz-result");
      const explain = q.querySelector(".quiz-explain");

      options.forEach((opt) => opt.addEventListener("click", () => {
        if (q.classList.contains("is-answered")) return;
        const picked = parseInt(opt.dataset.index, 10);
        const right = picked === answer;
        q.classList.add("is-answered", right ? "is-right" : "is-wrong");
        opt.classList.add("is-picked");
        q.dataset.picked = picked;
        options.forEach((o) => {
          o.disabled = true;
          if (parseInt(o.dataset.index, 10) === answer) o.classList.add("is-answer");
        });
        const correctText = options[answer - 1] ? options[answer - 1].textContent : "";
        result.textContent = right ? quiz.dataset.correct : `${quiz.dataset.wrong}${correctText}`;
        result.hidden = false;
        if (explain) explain.hidden = false;

        if (questions.every((x) => x.classList.contains("is-answered"))) {
          done.textContent = quiz.dataset.done;
          done.hidden = false;
          quiz.classList.add("is-done");
          const answers = questions.map((x) => parseInt(x.dataset.picked, 10));
          quiz.dispatchEvent(new CustomEvent("port:complete", { bubbles: true, detail: { answers } }));
        }
      }));
    });
  });
})();
