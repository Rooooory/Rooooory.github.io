/* ==========================================================================
   md.js — 轻量 Markdown 渲染（无依赖）
   支持：标题、段落、粗体、斜体、行内代码、代码块、列表、引用、表格、分隔线
   暴露：window.WB.md(src) / window.WB.inline(src) / window.WB.esc(s)
   ========================================================================== */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function inline(raw) {
    var s = esc(raw);
    // 行内代码先抽出来，避免里面的 * 被当成强调
    var codes = [];
    s = s.replace(/`([^`\n]+)`/g, function (_, c) {
      codes.push(c);
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) {
      return '<code>' + codes[+i] + '</code>';
    });
    return s;
  }

  function isTableSep(line) {
    return line != null && /^[\s|:\-]+$/.test(line) && line.indexOf('-') >= 0 && line.indexOf('|') >= 0;
  }

  function isFence(line) { return /^```/.test(line); }
  function isHeading(line) { return /^#{1,4}\s+/.test(line); }
  function isHr(line) { return /^\s*([-*_])(\s*\1){2,}\s*$/.test(line); }
  function isQuote(line) { return /^>\s?/.test(line); }
  function isUl(line) { return /^\s*[-*+]\s+/.test(line); }
  function isOl(line) { return /^\s*\d+[.)]\s+/.test(line); }

  function splitRow(line) {
    var t = line.trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.charAt(t.length - 1) === '|') t = t.slice(0, -1);
    return t.split('|').map(function (c) { return c.trim(); });
  }

  function mdToHtml(src) {
    if (src == null || src === '') return '';
    var lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    var n = lines.length;
    var i = 0;
    var out = [];

    while (i < n) {
      var line = lines[i];

      // 代码块
      if (isFence(line)) {
        var lang = line.slice(3).trim();
        var buf = [];
        i++;
        while (i < n && !isFence(lines[i])) { buf.push(lines[i]); i++; }
        i++; // 跳过结束围栏
        out.push('<pre class="code"><code' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }

      // 空行
      if (/^\s*$/.test(line)) { i++; continue; }

      // 标题
      var hm = line.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        var lv = Math.min(hm[1].length + 1, 5);
        out.push('<h' + lv + '>' + inline(hm[2]) + '</h' + lv + '>');
        i++;
        continue;
      }

      // 分隔线
      if (isHr(line)) { out.push('<hr>'); i++; continue; }

      // 引用
      if (isQuote(line)) {
        var q = [];
        while (i < n && isQuote(lines[i])) { q.push(lines[i].replace(/^>\s?/, '')); i++; }
        out.push('<blockquote>' + q.map(inline).join('<br>') + '</blockquote>');
        continue;
      }

      // 表格
      if (line.indexOf('|') >= 0 && i + 1 < n && isTableSep(lines[i + 1])) {
        var head = splitRow(line);
        var aligns = splitRow(lines[i + 1]).map(function (c) {
          var l = c.charAt(0) === ':';
          var r = c.charAt(c.length - 1) === ':';
          return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
        });
        i += 2;
        var rows = [];
        while (i < n && lines[i].indexOf('|') >= 0 && !/^\s*$/.test(lines[i])) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        var html = '<div class="tbl-wrap"><table><thead><tr>';
        head.forEach(function (c, k) {
          html += '<th' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(c) + '</th>';
        });
        html += '</tr></thead><tbody>';
        rows.forEach(function (r) {
          html += '<tr>';
          head.forEach(function (_, k) {
            html += '<td' + (aligns[k] ? ' style="text-align:' + aligns[k] + '"' : '') + '>' + inline(r[k] || '') + '</td>';
          });
          html += '</tr>';
        });
        html += '</tbody></table></div>';
        out.push(html);
        continue;
      }

      // 无序列表
      if (isUl(line)) {
        var items = [];
        while (i < n && isUl(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        out.push('<ul>' + items.map(function (t) { return '<li>' + inline(t) + '</li>'; }).join('') + '</ul>');
        continue;
      }

      // 有序列表
      if (isOl(line)) {
        var oitems = [];
        while (i < n && isOl(lines[i])) {
          oitems.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        out.push('<ol>' + oitems.map(function (t) { return '<li>' + inline(t) + '</li>'; }).join('') + '</ol>');
        continue;
      }

      // 段落
      var p = [line];
      i++;
      while (i < n && !/^\s*$/.test(lines[i]) &&
             !isFence(lines[i]) && !isHeading(lines[i]) && !isHr(lines[i]) &&
             !isQuote(lines[i]) && !isUl(lines[i]) && !isOl(lines[i]) &&
             !(lines[i].indexOf('|') >= 0 && i + 1 < n && isTableSep(lines[i + 1]))) {
        p.push(lines[i]);
        i++;
      }
      out.push('<p>' + p.map(inline).join('<br>') + '</p>');
    }

    return out.join('\n');
  }

  global.WB = global.WB || {};
  global.WB.md = mdToHtml;
  global.WB.inline = inline;
  global.WB.esc = esc;
})(window);
