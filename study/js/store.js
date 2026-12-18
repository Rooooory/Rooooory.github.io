/* ==========================================================================
   store.js — localStorage 持久化层
   键：
     wb408.notes.v1   章节自定义笔记块 { [chapterKey]: Block[] }（只有用户改过才写）
     wb408.answers.v1 作答记录 { [questionId]: { value, correct } }
     wb408.last.v1    最近学习位置 { course, chapter, tab }
   注意：localStorage 不可用（隐私模式等）时自动降级为内存存储，页面仍可用。
   ========================================================================== */
(function (global) {
  'use strict';

  var NOTES_KEY = 'wb408.notes.v1';
  var ANS_KEY = 'wb408.answers.v1';
  var LAST_KEY = 'wb408.last.v1';

  var memory = {};
  var persistent = true;

  function read(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw == null) return fallback;
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) {
      if (key in memory) return memory[key];
      return fallback;
    }
  }

  function write(key, val) {
    memory[key] = val;
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      persistent = false;
      return false;
    }
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  var notes = read(NOTES_KEY, {});
  var answers = read(ANS_KEY, {});
  var last = read(LAST_KEY, null);

  var Store = {
    /** 存储是否真的落盘（localStorage 可用） */
    persistent: function () { return persistent; },

    /** 取某章笔记块：用户改过用用户的，否则用种子 */
    getBlocks: function (chapter) {
      if (Object.prototype.hasOwnProperty.call(notes, chapter.key)) {
        return notes[chapter.key];
      }
      return clone(chapter.blocks);
    },

    isCustom: function (chapter) {
      return Object.prototype.hasOwnProperty.call(notes, chapter.key);
    },

    saveBlocks: function (chapter, blocks) {
      notes[chapter.key] = clone(blocks);
      return write(NOTES_KEY, notes);
    },

    /** 删除自定义，回退到种子笔记 */
    resetBlocks: function (chapter) {
      delete notes[chapter.key];
      write(NOTES_KEY, notes);
    },

    getAnswer: function (qid) {
      return answers[qid] || null;
    },

    setAnswer: function (qid, value, correct) {
      answers[qid] = { value: value, correct: correct };
      write(ANS_KEY, answers);
    },

    clearAnswer: function (qid) {
      delete answers[qid];
      write(ANS_KEY, answers);
    },

    clearAnswers: function (qids) {
      qids.forEach(function (id) { delete answers[id]; });
      write(ANS_KEY, answers);
    },

    setLast: function (course, chapter, tab) {
      last = { course: course, chapter: chapter, tab: tab };
      write(LAST_KEY, last);
    },

    getLast: function () {
      return last && last.course && last.chapter ? last : null;
    }
  };

  global.WB = global.WB || {};
  global.WB.Store = Store;
})(window);
