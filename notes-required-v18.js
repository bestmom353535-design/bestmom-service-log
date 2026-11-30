(() => {
  const previousOpenDay = window.openDay;
  if (typeof previousOpenDay !== 'function') return;

  function notesNoneChecked() {
    return Boolean(document.getElementById('notesNone')?.checked);
  }

  function syncNotesNoneState() {
    const notes = document.getElementById('notes');
    const checkbox = document.getElementById('notesNone');
    if (!notes || !checkbox) return;

    if (checkbox.checked) {
      notes.value = '이상없음';
      notes.readOnly = true;
      notes.style.background = '#f8fafc';
    } else {
      if (['없음','이상없음'].includes(String(notes.value || '').trim())) notes.value = '';
      notes.readOnly = false;
      notes.style.background = '';
    }

    notes.dispatchEvent(new Event('input', { bubbles: true }));
    notes.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function ensureNoneCheckbox() {
    const notes = document.getElementById('notes');
    if (!notes || document.getElementById('notesNone')) return;

    const label = notes.previousElementSibling;
    if (!label || label.tagName !== 'LABEL') return;

    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-left:10px;font-weight:700;font-size:13px;cursor:pointer;vertical-align:middle;';
    wrap.innerHTML = '<input id="notesNone" type="checkbox" style="width:18px;height:18px;min-height:0;margin:0"> <span>이상없음</span>';
    label.appendChild(wrap);

    const checkbox = wrap.querySelector('#notesNone');
    checkbox.checked = ['없음','이상없음'].includes(String(notes.value || '').trim());
    checkbox.disabled = Boolean(notes.disabled);
    checkbox.addEventListener('change', syncNotesNoneState);

    if (checkbox.checked) {
      notes.readOnly = true;
      notes.style.background = '#f8fafc';
    }
  }

  function requireNotes() {
    const notes = document.getElementById('notes');
    if (!notes || notes.disabled) return true;

    if (notesNoneChecked()) {
      if (String(notes.value || '').trim() !== '없음') notes.value = '이상없음';
      return true;
    }

    const value = String(notes.value || '').trim();
    const hasRealText = /[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]/.test(value);
    if (hasRealText) return true;

    alert('특이사항을 입력하거나 이상없음에 체크해주세요.');
    notes.focus();
    notes.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }


  // APP-121: compact multi-select assistant, only for editable caregiver records.
  const groups = [
    ['아기 관련', ['수유 및 배변 상태 양호함','수면 상태 양호함','평소와 특별한 변화 없음','수유량·수유 간격 변화','수면 상태 변화','배변 상태 변화','평소보다 많이 보챔','자주 게워냄','피부·배꼽 상태 변화','병원·예방접종']],
    ['산모님 관련', ['식사 및 휴식 잘하심','특별한 불편감 없음','수유 관련 도움드림','피곤해하심','몸이 불편하다고 하심','외출·병원 방문']],
    ['기타사항', ['산모님 요청사항 추가','가족 인원 추가']]
  ];
  const requestItem = '산모님 요청사항 추가';
  const allOptions = groups.flatMap(g => g[1]);
  const make = (tag, style, content) => {
    const el = document.createElement(tag);
    if (style) el.style.cssText = style;
    if (content !== undefined) el.textContent = content;
    return el;
  };

  function mountCaregiverNotes() {
    const notes = document.getElementById('notes');
    const label = notes?.previousElementSibling;
    if (!notes || notes.disabled || !label || label.tagName !== 'LABEL' || notes.dataset.compactNotes) return;
    notes.dataset.compactNotes = '1';
    // Remove the earlier recommendation UI; retain the original content validator.
    const oldGuide = notes.nextElementSibling;
    if (oldGuide?.querySelector('button')?.textContent === '짧은 문구 추천') oldGuide.remove();
    label.textContent = '특이사항 작성';
    label.append(make('span', 'color:#b91c1c;font-size:12px;font-weight:700;margin-left:5px;', '*필수'));
    label.style.fontSize = '15px';
    label.htmlFor = 'notes';
    notes.placeholder = '특이사항을 직접 작성해 주세요.';
    const other = document.getElementById('other');
    for (const field of [notes, other].filter(Boolean)) {
      field.rows = 2;
      field.style.cssText += ';min-height:60px;height:60px;padding:8px 10px;resize:vertical;overflow-y:auto;font-size:16px;line-height:1.35;';
    }
    const original = notes.value;
    const selected = new Set();
    let requestText = '';
    const directLines = [];
    // Stored selections are ordinary notes text; recover exact option lines on reopening.
    original.split('\n').forEach(line => {
      if (allOptions.includes(line)) selected.add(line);
      else if (line.startsWith(requestItem + ': ') && !selected.has(requestItem)) {
        selected.add(requestItem);
        requestText = line.slice(requestItem.length + 2);
      } else directLines.push(line);
    });
    notes.value = directLines.join('\n');
    // Keep older notes verbatim if no new-format selection was recognized.
    if (!selected.size) notes.value = original;
    const initialDirect = notes.value;
    const initialSelected = [...selected].join('\n');
    const initialRequest = requestText;
    const resizeField = field => {
      field.style.height = '60px';
      field.style.height = Math.max(60, field.scrollHeight + 2) + 'px';
    };
    const resize = () => resizeField(notes);
    for (const field of [notes, other].filter(Boolean)) {
      field.addEventListener('input', () => resizeField(field));
      resizeField(field);
    }
    const root = make('div', 'display:grid;gap:4px;margin-top:5px;min-width:0;');
    root.dataset.compactNotesPicker = '1';
    const hint = make('div', 'font-size:13px;line-height:1.4;color:#374151;font-weight:600;', '직접 작성하거나 아래에서 1개 이상 선택해 주세요.');
    root.append(hint);
    const panels = [];
    const heads = [];
    const counters = [];
    let opened = -1;
    function refresh() {
      groups.forEach((g, i) => {
        const n = g[1].filter(x => selected.has(x)).length;
        counters[i].textContent = n ? n + '개 선택' : '눌러서 선택';
        counters[i].style.color = n ? '#166534' : '#4b5563';
        panels[i].hidden = opened !== i;
        heads[i].setAttribute('aria-expanded', String(opened === i));
        heads[i].lastElementChild.textContent = opened === i ? '▴' : '▾';
      });
    }
    groups.forEach(([name, items], i) => {
      const section = make('div','border:1px solid #d1d5db;border-radius:9px;overflow:hidden;min-width:0;');
      const head = make('button','display:flex;width:100%;align-items:center;gap:7px;text-align:left;background:#f8fafc;color:#111827;border-radius:0;min-height:44px;padding:6px 10px;font-size:15px;');
      head.type = 'button';
      const nameEl = make('span','flex:1;min-width:0;',name);
      const counter = make('span','font-size:13px;white-space:nowrap;font-weight:600;');
      const arrow = make('span','font-size:18px;line-height:1;','▾');
      arrow.setAttribute('aria-hidden','true');
      head.append(nameEl,counter,arrow);
      const panel = make('div','padding:2px 9px 5px;border-top:1px solid #e5e7eb;');
      panel.id = 'bmNotesPanel' + i;
      head.setAttribute('aria-controls',panel.id);
      head.onclick = () => { opened = opened === i ? -1 : i; refresh(); };
      heads.push(head); counters.push(counter); panels.push(panel);
      items.forEach(item => {
        const row = make('label','display:flex;gap:9px;align-items:center;min-height:44px;margin:0;padding:3px 1px;font-size:15px;line-height:1.35;font-weight:600;cursor:pointer;');
        const check = make('input','width:22px;height:22px;min-height:0;padding:0;margin:0;flex:0 0 22px;accent-color:#111827;');
        check.type = 'checkbox';
        check.checked = selected.has(item);
        row.append(check,make('span','',item));
        panel.append(row);
        let requestInput;
        if (item === requestItem) {
          requestInput = make('textarea','min-height:52px;height:52px;resize:vertical;margin:0 0 5px;font-size:16px;padding:7px 9px;');
          requestInput.rows = 2;
          requestInput.placeholder = '요청사항 입력 (선택)';
          requestInput.setAttribute('aria-label','추가 요청사항 (선택)');
          requestInput.value = requestText;
          requestInput.hidden = !check.checked;
          requestInput.addEventListener('input', () => { requestText = requestInput.value; });
          panel.append(requestInput);
        }
        check.onchange = () => {
          if (check.checked) selected.add(item);
          else selected.delete(item);
          if (requestInput) requestInput.hidden = !check.checked;
          refresh();
        };
      });
      section.append(head,panel);
      root.append(section);
    });
    notes.insertAdjacentElement('afterend',root);
    refresh();

    function composedNotes() {
      const direct = notes.value.trim();
      if (notes.value === initialDirect && [...selected].join('\n') === initialSelected && requestText === initialRequest) return original.trim();
      const lines = allOptions.filter(x => selected.has(x)).map(x => x === requestItem && requestText.trim() ? x + ': ' + requestText.trim().replace(/\s*\n\s*/g,' ') : x);
      return [direct,...lines].filter(Boolean).join('\n');
    }
    function validate() {
      if (selected.size || /[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]/.test(notes.value.trim())) return true;
      alert('특이사항을 직접 작성하거나 아래에서 1개 이상 선택해 주세요.');
      notes.scrollIntoView({behavior:'smooth',block:'center'});
      return false;
    }
    // Both existing save and signature paths read #notes. Combine only at submit;
    // restore the editor if validation or another existing save step prevents navigation.
    for (const id of ['save','sign']) {
      const button = document.getElementById(id);
      const previous = button?.onclick;
      if (typeof previous !== 'function') continue;
      let busy = false;
      button.onclick = async function(event) {
        if (busy || button.disabled || !validate()) return;
        const direct = notes.value;
        const combined = composedNotes();
        busy = true;
        notes.value = combined;
        try {
          return await previous.call(button,event);
        } finally {
          busy = false;
          if (document.getElementById('notes') === notes && notes.value === combined) {
            notes.value = direct;
            resize();
          }
        }
      };
    }
  }

  window.openDay = async function openDayWithRequiredNotes(day, adminMode) {
    await previousOpenDay(day, adminMode);

    if (!adminMode) {
      mountCaregiverNotes();
      return;
    }

    const notes = document.getElementById('notes');
    const label = notes?.previousElementSibling;
    if (label && label.tagName === 'LABEL' && !label.dataset.requiredNote) {
      label.insertAdjacentHTML('beforeend', ' <span style="color:#dc2626;font-weight:700">· 필수</span>');
      label.dataset.requiredNote = '1';
    }

    ensureNoneCheckbox();

    const saveButton = document.getElementById('save');
    if (saveButton && typeof saveButton.onclick === 'function') {
      const originalSaveClick = saveButton.onclick;
      saveButton.onclick = async (event) => {
        if (!requireNotes()) return;
        return originalSaveClick.call(saveButton, event);
      };
    }

    const signButton = document.getElementById('sign');
    if (signButton && typeof signButton.onclick === 'function') {
      const originalSignClick = signButton.onclick;
      signButton.onclick = async (event) => {
        if (!requireNotes()) return;
        return originalSignClick.call(signButton, event);
      };
    }
  };
})();
