(() => {
  const STORAGE_KEY = "lsd_progress_v1";
  const QUESTIONS = window.LSD_QUESTIONS || [];
  const CHAPTERS = window.LSD_CHAPTERS || [];
  const LETTERS = ["A", "B", "C", "D"];

  // Persistent state
  let progress = loadProgress();

  // Active quiz session
  let quiz = {
    mode: "practice", // "practice" | "exam"
    title: "Ôn tập",
    items: [],
    index: 0,
    answers: {}, // index -> chosenOptionIndex
    timerId: null,
    secondsLeft: 0
  };

  // Flashcard session
  let fc = {
    items: [...QUESTIONS],
    index: 0,
    flipped: false
  };

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          mastered: parsed.mastered || {},
          mistakes: parsed.mistakes || {},
          starred: parsed.starred || {}
        };
      }
    } catch (_) {}
    return { mastered: {}, mistakes: {}, starred: {} };
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch (_) {}
    updateStatsUI();
  }

  function normalizeText(str) {
    return (str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getChapterLabel(chapterId) {
    const ch = CHAPTERS.find((c) => c.id === chapterId);
    return ch ? `${ch.short}: ${ch.title}` : `Chương ${chapterId}`;
  }

  function getChapterShort(chapterId) {
    const ch = CHAPTERS.find((c) => c.id === chapterId);
    return ch ? ch.short : `Chương ${chapterId}`;
  }

  // View switching
  function switchView(viewName) {
    if (viewName !== "quiz" && quiz.timerId) {
      clearInterval(quiz.timerId);
      quiz.timerId = null;
    }

    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.view === viewName);
    });

    if (viewName === "home") updateStatsUI();
    if (viewName === "flashcard") renderFlashcard();
    if (viewName === "bank") renderBank();
  }

  // Stats & Dashboard
  function updateStatsUI() {
    const masteredCount = Object.keys(progress.mastered).length;
    const mistakeCount = Object.keys(progress.mistakes).length;
    const starredCount = Object.keys(progress.starred).length;
    const total = QUESTIONS.length || 360;
    const pct = Math.round((masteredCount / total) * 100);

    document.getElementById("top-mastered").textContent = masteredCount;
    document.getElementById("top-mistakes").textContent = mistakeCount;
    document.getElementById("overall-percent").textContent = `${pct}%`;
    document.getElementById("stat-mastered").textContent = `${masteredCount}/${total}`;
    document.getElementById("stat-mistakes").textContent = mistakeCount;
    document.getElementById("stat-starred").textContent = starredCount;
    document.getElementById("mistake-count-btn").textContent = mistakeCount;
    document.getElementById("starred-count-btn").textContent = starredCount;

    renderChapterGrid();
  }

  function renderChapterGrid() {
    const grid = document.getElementById("chapter-grid");
    grid.innerHTML = "";

    CHAPTERS.forEach((ch) => {
      const chQuestions = QUESTIONS.filter((q) => q.chapter === ch.id);
      const doneCount = chQuestions.filter((q) => progress.mastered[q.id]).length;
      const pct = chQuestions.length ? Math.round((doneCount / chQuestions.length) * 100) : 0;

      const card = document.createElement("div");
      card.className = "chapter-card";
      card.innerHTML = `
        <div>
          <div class="chapter-card-top">
            <span class="chapter-badge">${ch.short}</span>
            <span class="chapter-count">${chQuestions.length} câu</span>
          </div>
          <div class="chapter-title" style="margin-top: 8px;">${ch.title}</div>
        </div>
        <div>
          <div class="chapter-bar">
            <div class="chapter-bar-fill" style="width: ${pct}%"></div>
          </div>
          <div class="chapter-card-footer" style="margin-top: 8px;">
            <span>Đã thuộc: <strong>${doneCount}/${chQuestions.length}</strong> (${pct}%)</span>
            <button class="btn btn-sm btn-primary">Ôn chương này</button>
          </div>
        </div>
      `;
      card.querySelector("button").addEventListener("click", () => startChapterQuiz(ch.id));
      grid.appendChild(card);
    });
  }

  // Quiz starters
  function startQuiz(items, mode, title) {
    if (!items.length) {
      alert("Không có câu hỏi nào phù hợp trong mục này!");
      return;
    }

    if (quiz.timerId) {
      clearInterval(quiz.timerId);
      quiz.timerId = null;
    }

    quiz = {
      mode,
      title,
      items,
      index: 0,
      answers: {},
      timerId: null,
      secondsLeft: mode === "exam" ? 30 * 60 : 0
    };

    document.getElementById("quiz-mode-badge").textContent = title;
    const timerEl = document.getElementById("quiz-timer");
    const submitBtn = document.getElementById("btn-submit-exam");

    if (mode === "exam") {
      timerEl.classList.remove("hidden");
      submitBtn.classList.remove("hidden");
      updateTimerDisplay();
      quiz.timerId = setInterval(() => {
        quiz.secondsLeft--;
        updateTimerDisplay();
        if (quiz.secondsLeft <= 0) {
          clearInterval(quiz.timerId);
          quiz.timerId = null;
          finishExam();
        }
      }, 1000);
    } else {
      timerEl.classList.add("hidden");
      submitBtn.classList.add("hidden");
    }

    renderDrawer();
    renderQuestion();
    switchView("quiz");
  }

  function updateTimerDisplay() {
    const m = Math.floor(quiz.secondsLeft / 60);
    const s = quiz.secondsLeft % 60;
    document.getElementById("quiz-timer").textContent =
      `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function startChapterQuiz(chapterId) {
    const shuffle = document.getElementById("opt-shuffle").checked;
    const unmasteredOnly = document.getElementById("opt-unmastered-only").checked;

    let pool = QUESTIONS.filter((q) => q.chapter === chapterId);
    if (unmasteredOnly) {
      pool = pool.filter((q) => !progress.mastered[q.id]);
    }
    if (shuffle) pool = shuffleArray(pool);
    startQuiz(pool, "practice", getChapterShort(chapterId));
  }

  function startExam() {
    const pool = shuffleArray(QUESTIONS).slice(0, 40);
    startQuiz(pool, "exam", "Thi thử (40 câu)");
  }

  function startMistakesQuiz() {
    const pool = shuffleArray(QUESTIONS.filter((q) => progress.mistakes[q.id]));
    if (!pool.length) {
      alert("Tuyệt vời! Bạn chưa có câu nào trong sổ tay lỗi sai.");
      return;
    }
    startQuiz(pool, "practice", "Ôn câu hay sai");
  }

  function startStarredQuiz() {
    const pool = shuffleArray(QUESTIONS.filter((q) => progress.starred[q.id]));
    if (!pool.length) {
      alert("Bạn chưa đánh dấu sao câu hỏi nào.");
      return;
    }
    startQuiz(pool, "practice", "Câu đánh dấu sao");
  }

  function startAllQuiz() {
    const shuffle = document.getElementById("opt-shuffle").checked;
    const unmasteredOnly = document.getElementById("opt-unmastered-only").checked;
    let pool = [...QUESTIONS];
    if (unmasteredOnly) pool = pool.filter((q) => !progress.mastered[q.id]);
    if (shuffle) pool = shuffleArray(pool);
    startQuiz(pool, "practice", "Toàn bộ 360 câu");
  }

  // Render Quiz Question
  function renderQuestion() {
    const q = quiz.items[quiz.index];
    const total = quiz.items.length;

    document.getElementById("quiz-counter").textContent = `Câu ${quiz.index + 1} / ${total}`;
    document.getElementById("quiz-progress-fill").style.width = `${((quiz.index + 1) / total) * 100}%`;
    document.getElementById("q-chapter-tag").textContent = getChapterLabel(q.chapter);
    document.getElementById("q-id-tag").textContent = `Câu #${q.id}`;
    document.getElementById("question-text").textContent = q.q;

    const starBtn = document.getElementById("btn-star-q");
    const isStarred = !!progress.starred[q.id];
    starBtn.textContent = isStarred ? "★" : "☆";
    starBtn.classList.toggle("starred", isStarred);

    const optionsEl = document.getElementById("options-list");
    optionsEl.innerHTML = "";

    const chosen = quiz.answers[quiz.index];
    const isAnswered = chosen !== undefined;

    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.className = "option-btn";
      btn.innerHTML = `
        <span class="option-letter">${LETTERS[idx]}</span>
        <span>${optText}</span>
      `;

      if (quiz.mode === "practice" && isAnswered) {
        btn.disabled = true;
        if (idx === q.ans) btn.classList.add("correct");
        else if (idx === chosen) btn.classList.add("wrong");
      } else if (quiz.mode === "exam" && isAnswered && idx === chosen) {
        btn.classList.add("selected");
      }

      btn.addEventListener("click", () => selectOption(idx));
      optionsEl.appendChild(btn);
    });

    const tipBox = document.getElementById("tip-box");
    if (quiz.mode === "practice" && isAnswered && q.tip) {
      document.getElementById("tip-content").textContent = q.tip;
      tipBox.classList.remove("hidden");
    } else {
      tipBox.classList.add("hidden");
    }

    document.getElementById("btn-prev-q").disabled = quiz.index === 0;
    const nextBtn = document.getElementById("btn-next-q");
    if (quiz.index === total - 1) {
      nextBtn.textContent = quiz.mode === "exam" ? "Nộp bài ✓" : "Xem tổng kết →";
    } else {
      nextBtn.textContent = "Câu tiếp →";
    }

    updateDrawerHighlight();
  }

  function recordAnswerProgress(q, isCorrect) {
    if (isCorrect) {
      if (progress.mistakes[q.id]) {
        progress.mistakes[q.id] -= 1;
        if (progress.mistakes[q.id] <= 0) {
          delete progress.mistakes[q.id];
          progress.mastered[q.id] = true;
        }
      } else {
        progress.mastered[q.id] = true;
      }
    } else {
      delete progress.mastered[q.id];
      progress.mistakes[q.id] = 2; // cần trả lời đúng 2 lần để xóa khỏi sổ lỗi sai
    }
    saveProgress();
  }

  function selectOption(optIndex) {
    const q = quiz.items[quiz.index];
    if (quiz.mode === "practice" && quiz.answers[quiz.index] !== undefined) {
      return;
    }

    quiz.answers[quiz.index] = optIndex;
    if (quiz.mode === "practice") {
      recordAnswerProgress(q, optIndex === q.ans);
    }
    renderQuestion();
  }

  function renderDrawer() {
    const grid = document.getElementById("drawer-grid");
    grid.innerHTML = "";
    quiz.items.forEach((_, i) => {
      const btn = document.createElement("button");
      btn.className = "drawer-item";
      btn.textContent = i + 1;
      btn.addEventListener("click", () => {
        quiz.index = i;
        renderQuestion();
      });
      grid.appendChild(btn);
    });
    updateDrawerHighlight();
  }

  function updateDrawerHighlight() {
    const items = document.querySelectorAll("#drawer-grid .drawer-item");
    items.forEach((btn, i) => {
      btn.classList.remove("current", "answered", "correct", "wrong");
      if (i === quiz.index) btn.classList.add("current");
      const ans = quiz.answers[i];
      if (ans !== undefined) {
        if (quiz.mode === "exam") {
          btn.classList.add("answered");
        } else {
          const q = quiz.items[i];
          btn.classList.add(ans === q.ans ? "correct" : "wrong");
        }
      }
    });
  }

  function finishExam() {
    if (quiz.timerId) {
      clearInterval(quiz.timerId);
      quiz.timerId = null;
    }

    let correctCount = 0;
    const wrongItems = [];

    quiz.items.forEach((q, idx) => {
      const chosen = quiz.answers[idx];
      const isCorrect = chosen === q.ans;
      if (isCorrect) {
        correctCount++;
      } else {
        wrongItems.push(q);
      }
      if (quiz.mode === "exam") {
        recordAnswerProgress(q, isCorrect);
      }
    });

    const total = quiz.items.length;
    const pct = Math.round((correctCount / total) * 100);

    document.getElementById("res-score").textContent = `${correctCount}/${total}`;
    document.getElementById("res-pct").textContent = `${pct}%`;
    document.getElementById("res-title").textContent =
      pct >= 80 ? "Xuất sắc! Bạn nắm rất vững bài." : pct >= 50 ? "Khá tốt! Hãy ôn thêm các câu sai." : "Cần ôn tập kỹ hơn các từ khóa!";
    document.getElementById("res-subtitle").textContent =
      `Bạn trả lời đúng ${correctCount} trên ${total} câu (${wrongItems.length} câu cần xem lại).`;

    const retryBtn = document.getElementById("btn-retry-wrong");
    retryBtn.style.display = wrongItems.length ? "inline-flex" : "none";
    retryBtn.onclick = () => startQuiz(wrongItems, "practice", "Làm lại câu sai");

    renderResultReview();
    switchView("result");
  }

  function renderResultReview() {
    const wrongOnly = document.getElementById("opt-show-wrong-only").checked;
    const list = document.getElementById("result-review-list");
    list.innerHTML = "";

    quiz.items.forEach((q, idx) => {
      const chosen = quiz.answers[idx];
      const isCorrect = chosen === q.ans;
      if (wrongOnly && isCorrect) return;

      const div = document.createElement("div");
      div.className = `review-item ${isCorrect ? "is-correct" : "is-wrong"}`;
      const chosenText = chosen !== undefined ? `${LETTERS[chosen]}. ${q.options[chosen]}` : "Chưa chọn";
      div.innerHTML = `
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:4px;">
          ${getChapterShort(q.chapter)} · Câu #${q.id}
        </div>
        <div style="font-weight:700; margin-bottom:8px;">${idx + 1}. ${q.q}</div>
        <div style="font-size:14px; margin-bottom:4px;">
          Bạn chọn: <strong style="color:${isCorrect ? "var(--success)" : "var(--danger)"}">${chosenText}</strong>
        </div>
        ${!isCorrect ? `<div style="font-size:14px; margin-bottom:6px;">Đáp án đúng: <strong style="color:var(--success)">${LETTERS[q.ans]}. ${q.options[q.ans]}</strong></div>` : ""}
        ${q.tip ? `<div class="bank-item-tip">💡 ${q.tip}</div>` : ""}
      `;
      list.appendChild(div);
    });

    if (!list.children.length) {
      list.innerHTML = `<div class="review-item is-correct">Không có câu nào sai. Chúc mừng bạn!</div>`;
    }
  }

  // Flashcards
  function populateChapterSelects() {
    const fcSelect = document.getElementById("fc-chapter-select");
    const bankSelect = document.getElementById("bank-chapter-filter");
    CHAPTERS.forEach((ch) => {
      const opt1 = document.createElement("option");
      opt1.value = String(ch.id);
      opt1.textContent = `${ch.short}: ${ch.title}`;
      fcSelect.appendChild(opt1);

      const opt2 = opt1.cloneNode(true);
      bankSelect.appendChild(opt2);
    });
  }

  function filterFlashcards() {
    const val = document.getElementById("fc-chapter-select").value;
    if (val === "all") fc.items = [...QUESTIONS];
    else if (val === "mistakes") fc.items = QUESTIONS.filter((q) => progress.mistakes[q.id]);
    else if (val === "starred") fc.items = QUESTIONS.filter((q) => progress.starred[q.id]);
    else fc.items = QUESTIONS.filter((q) => q.chapter === Number(val));

    fc.index = 0;
    fc.flipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const cardEl = document.getElementById("flashcard-el");
    cardEl.classList.toggle("flipped", fc.flipped);

    if (!fc.items.length) {
      document.getElementById("fc-counter").textContent = "0 / 0";
      document.getElementById("fc-badge-front").textContent = "Trống";
      document.getElementById("fc-question").textContent = "Không có thẻ nào trong bộ lọc này.";
      document.getElementById("fc-answer").textContent = "";
      document.getElementById("fc-tip").textContent = "";
      return;
    }

    const q = fc.items[fc.index];
    document.getElementById("fc-counter").textContent = `Thẻ ${fc.index + 1} / ${fc.items.length}`;
    document.getElementById("fc-badge-front").textContent = `${getChapterShort(q.chapter)} · Câu #${q.id}`;
    document.getElementById("fc-question").textContent = q.q;
    document.getElementById("fc-answer").textContent = `${LETTERS[q.ans]}. ${q.options[q.ans]}`;
    document.getElementById("fc-tip").textContent = q.tip ? `💡 Mẹo nhớ: ${q.tip}` : "";
  }

  // Question Bank
  function renderBank() {
    const query = normalizeText(document.getElementById("bank-search").value.trim());
    const chFilter = document.getElementById("bank-chapter-filter").value;
    const statusFilter = document.getElementById("bank-status-filter").value;
    const showTips = document.getElementById("bank-show-tips").checked;

    const filtered = QUESTIONS.filter((q) => {
      if (chFilter !== "all" && q.chapter !== Number(chFilter)) return false;
      if (statusFilter === "mastered" && !progress.mastered[q.id]) return false;
      if (statusFilter === "mistake" && !progress.mistakes[q.id]) return false;
      if (statusFilter === "starred" && !progress.starred[q.id]) return false;
      if (statusFilter === "unseen" && (progress.mastered[q.id] || progress.mistakes[q.id])) return false;

      if (query) {
        const hay = normalizeText(`${q.id} ${q.q} ${q.options.join(" ")} ${q.tip || ""}`);
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    document.getElementById("bank-count").textContent = `Hiển thị ${filtered.length} / ${QUESTIONS.length} câu hỏi`;

    const list = document.getElementById("bank-list");
    list.innerHTML = "";
    const fragment = document.createDocumentFragment();

    filtered.forEach((q) => {
      const div = document.createElement("div");
      div.className = "bank-item";
      div.innerHTML = `
        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:6px; font-size:12.5px; color:var(--text-muted);">
          <span><strong>${getChapterShort(q.chapter)}</strong> · Câu #${q.id}</span>
          <span>${progress.mastered[q.id] ? "✓ Đã thuộc" : progress.mistakes[q.id] ? "✗ Hay sai" : "Chưa làm"}</span>
        </div>
        <div class="bank-item-q">${q.q}</div>
        ${showTips ? `
          <div class="bank-item-ans">Đáp án đúng: ${LETTERS[q.ans]}. ${q.options[q.ans]}</div>
          ${q.tip ? `<div class="bank-item-tip">💡 ${q.tip}</div>` : ""}
        ` : ""}
      `;
      fragment.appendChild(div);
    });

    list.appendChild(fragment);
  }

  // Event wiring
  function bindEvents() {
    document.getElementById("nav-home-btn").addEventListener("click", () => switchView("home"));
    document.querySelectorAll(".nav-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    document.getElementById("btn-start-exam").addEventListener("click", startExam);
    document.getElementById("btn-start-mistakes").addEventListener("click", startMistakesQuiz);
    document.getElementById("btn-start-starred").addEventListener("click", startStarredQuiz);
    document.getElementById("btn-start-all").addEventListener("click", startAllQuiz);
    document.getElementById("btn-open-guide").addEventListener("click", () => switchView("guide"));

    document.getElementById("btn-reset-progress").addEventListener("click", () => {
      if (confirm("Bạn có chắc muốn xóa toàn bộ tiến độ đã học để làm lại từ đầu?")) {
        progress = { mastered: {}, mistakes: {}, starred: {} };
        saveProgress();
      }
    });

    document.getElementById("btn-quiz-exit").addEventListener("click", () => switchView("home"));
    document.getElementById("btn-toggle-nav").addEventListener("click", () => {
      document.getElementById("question-drawer").classList.toggle("hidden");
    });

    document.getElementById("btn-submit-exam").addEventListener("click", () => {
      const answeredCount = Object.keys(quiz.answers).length;
      if (answeredCount < quiz.items.length) {
        if (!confirm(`Bạn mới làm ${answeredCount}/${quiz.items.length} câu. Vẫn nộp bài?`)) return;
      }
      finishExam();
    });

    document.getElementById("btn-star-q").addEventListener("click", () => {
      const q = quiz.items[quiz.index];
      if (progress.starred[q.id]) delete progress.starred[q.id];
      else progress.starred[q.id] = true;
      saveProgress();
      renderQuestion();
    });

    document.getElementById("btn-prev-q").addEventListener("click", () => {
      if (quiz.index > 0) {
        quiz.index--;
        renderQuestion();
      }
    });

    document.getElementById("btn-next-q").addEventListener("click", () => {
      if (quiz.index < quiz.items.length - 1) {
        quiz.index++;
        renderQuestion();
      } else {
        finishExam();
      }
    });

    document.getElementById("opt-show-wrong-only").addEventListener("change", renderResultReview);
    document.getElementById("btn-result-home").addEventListener("click", () => switchView("home"));

    // Flashcard events
    document.getElementById("fc-chapter-select").addEventListener("change", filterFlashcards);
    document.getElementById("btn-fc-shuffle").addEventListener("click", () => {
      fc.items = shuffleArray(fc.items);
      fc.index = 0;
      fc.flipped = false;
      renderFlashcard();
    });
    document.getElementById("flashcard-el").addEventListener("click", () => {
      fc.flipped = !fc.flipped;
      renderFlashcard();
    });
    document.getElementById("btn-fc-prev").addEventListener("click", () => {
      if (!fc.items.length) return;
      fc.index = (fc.index - 1 + fc.items.length) % fc.items.length;
      fc.flipped = false;
      renderFlashcard();
    });
    document.getElementById("btn-fc-next").addEventListener("click", () => {
      if (!fc.items.length) return;
      fc.index = (fc.index + 1) % fc.items.length;
      fc.flipped = false;
      renderFlashcard();
    });
    document.getElementById("btn-fc-hard").addEventListener("click", () => {
      if (!fc.items.length) return;
      const q = fc.items[fc.index];
      recordAnswerProgress(q, false);
      fc.index = (fc.index + 1) % fc.items.length;
      fc.flipped = false;
      renderFlashcard();
    });
    document.getElementById("btn-fc-know").addEventListener("click", () => {
      if (!fc.items.length) return;
      const q = fc.items[fc.index];
      recordAnswerProgress(q, true);
      fc.index = (fc.index + 1) % fc.items.length;
      fc.flipped = false;
      renderFlashcard();
    });

    // Bank events
    document.getElementById("bank-search").addEventListener("input", renderBank);
    document.getElementById("bank-chapter-filter").addEventListener("change", renderBank);
    document.getElementById("bank-status-filter").addEventListener("change", renderBank);
    document.getElementById("bank-show-tips").addEventListener("change", renderBank);

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;

      const quizActive = document.getElementById("view-quiz").classList.contains("active");
      const fcActive = document.getElementById("view-flashcard").classList.contains("active");

      if (quizActive) {
        const key = e.key.toLowerCase();
        if (["1", "a"].includes(key)) selectOption(0);
        else if (["2", "b"].includes(key)) selectOption(1);
        else if (["3", "c"].includes(key)) selectOption(2);
        else if (["4", "d"].includes(key)) selectOption(3);
        else if (e.key === "ArrowRight" || e.key === "Enter") {
          e.preventDefault();
          document.getElementById("btn-next-q").click();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          document.getElementById("btn-prev-q").click();
        } else if (key === "s") {
          document.getElementById("btn-star-q").click();
        }
      } else if (fcActive) {
        if (e.code === "Space") {
          e.preventDefault();
          fc.flipped = !fc.flipped;
          renderFlashcard();
        } else if (e.key === "ArrowRight") {
          document.getElementById("btn-fc-next").click();
        } else if (e.key === "ArrowLeft") {
          document.getElementById("btn-fc-prev").click();
        }
      }
    });
  }

  // Init
  populateChapterSelects();
  bindEvents();
  updateStatsUI();
})();
