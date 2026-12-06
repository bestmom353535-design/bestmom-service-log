(() => {
  if (window.__BESTMOM_TWIN_DUAL_STAGING__) return;
  window.__BESTMOM_TWIN_DUAL_STAGING__ = true;
  const originalOpenCase = window.openCase;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const el = id => document.getElementById(id);
  const admin = () => me?.role === 'admin';
  async function rpc(name, args) {
    const {data,error} = await sb.rpc(name,args);
    if(error) throw error;
    return data;
  }
  async function getRows(table, id) {
    const {data,error}=await sb.from(table).select('*').eq('case_id',id).order('service_day');
    if(error) throw error;
    return data || [];
  }
  const babyName=(c,n)=> (n===1?c.baby_name:c.baby2_name)||('신생아 '+n);
  const num = id => el(id).value === '' ? null : Number(el(id).value);
  const one = name => document.querySelector('input[name="'+name+'"]:checked')?.value || null;
  const many = name => [...document.querySelectorAll('input[name="'+name+'"]:checked')].map(x=>x.value);
  const choices = (name, options, value, multi=false)=>choiceGroup(name,options,value,multi,false);
  const input = (id,label,value,min=0,max='',step=1)=>'<div><label>'+esc(label)+'</label><input id="'+id+'" type="number" inputmode="decimal" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(value??'')+'"></div>';
  const group = (label,name,opts,value,multi=false)=>'<p><b>'+esc(label)+'</b></p>'+choices(name,opts,value,multi);
  const fail=e=>alertMsg(e?.message || '처리하지 못했습니다.');
  const allCaregivers=async()=> (await getCaregivers()).filter(x=>x.active);
  const options=(list,value)=>'<option value="">선택</option>'+list.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===value?'selected':'')+'>'+esc(x.full_name)+'</option>').join('');
  function configPanel(c) {
    if (!admin() || c.status!=='active' || Number(c.baby_count)!==2) return;
    const root=el('main')?.querySelector('.card');
    if(!root)return;
    const box=document.createElement('section');
    box.className='notice mt';
    const btn=document.createElement('button');
    btn.className='secondary';
    btn.textContent='쌍둥이 -2형 · 관리사 2명 배정';
    box.appendChild(btn);
    root.appendChild(box);
    btn.onclick=async()=>{
      try {
        const list=await allCaregivers();
        box.innerHTML='<label>신생아 ① 담당 관리사</label><select id="tdCfg1">'+options(list,c.caregiver_id)+'</select><label>신생아 ② 담당 관리사</label><select id="tdCfg2">'+options(list,null)+'</select><p class="muted tiny">공통 기록: ① 홀수 일차, ② 짝수 일차. 기존 기록이 있는 서비스는 전환할 수 없습니다.</p><button id="tdCfgSave" class="primary">2인 배정 저장</button>';
        el('tdCfgSave').onclick=async()=>{
          const a=el('tdCfg1').value,b=el('tdCfg2').value;
          if(!a||!b||a===b)return alertMsg('서로 다른 관리사 두 명을 지정해주세요.');
          if(!confirm('쌍둥이 2인 배정을 설정할까요?'))return;
          el('tdCfgSave').disabled=true;
          try{await rpc('twin_dual_configure',{p_case:c.id,p_first:a,p_second:b});await window.openCase(c.id,true);}
          catch(e){fail(e);if(el('tdCfgSave'))el('tdCfgSave').disabled=false;}
        };
      } catch(e){fail(e);}
    };
  }
  async function renderCase(c) {
    currentCase=c;currentRecord=null;
    const [days,entries]=await Promise.all([getRows('twin_dual_days',c.id),getRows('twin_dual_entries',c.id)]);
    const list=admin()?await allCaregivers():[];
    const name=id=>list.find(x=>x.id===id)?.full_name||'기존 배정';
    const root=el('main');
    root.innerHTML='<div class="card"><div class="row space"><h3>'+esc(c.mother_name)+' 산모님 · 쌍둥이 -2형</h3><button id="tdBack" class="secondary">목록</button></div><p class="muted">공통 기록은 실제 서비스 일차별 홀수·짝수 교대</p><div id="tdDays"></div></div><div id="tdDay"></div>';
    el('tdBack').onclick=()=>admin()?window.adminCases():caregiverHome();
    const daysEl=el('tdDays');
    for(const d of days){
      const own=me.id===d.caregiver_1?1:me.id===d.caregiver_2?2:0;
      if(!admin()&&!own)continue;
      const records=entries.filter(e=>e.service_day===d.service_day);
      const done=n=>records.some(x=>x.baby_no===n);
      const row=document.createElement('div');
      row.className='case';
      row.innerHTML='<b>'+d.service_day+'일차 · '+esc(d.service_date||'날짜 미입력')+'</b><div class="muted">'+(admin()?'① '+esc(name(d.caregiver_1))+' '+(done(1)?'작성':'미작성')+' / ② '+esc(name(d.caregiver_2))+' '+(done(2)?'작성':'미작성'):'내 담당: '+esc(babyName(c,own))+' · '+(done(own)?'작성 완료':'미작성'))+' · '+(d.finalized_at?'서명 완료':(admin()?'공통 '+d.common_owner+'번':d.common_owner===own?'오늘 공통 기록 담당':'오늘 아기 기록만 작성'))+'</div>';
      const button=document.createElement('button');
      button.className='secondary mt';
      button.textContent=d.finalized_at?'완료 기록 확인':admin()?'작성 현황 / 서명 확인':'기록 입력';
      button.onclick=()=>renderDay(c,d,records,list).catch(fail);
      row.appendChild(button);daysEl.appendChild(row);
    }
    if(admin()){
      const pdf=document.createElement('button');pdf.className='secondary mt';pdf.textContent='기존 통합 PDF 보기 (서명 완료 기록)';pdf.onclick=()=>window.makePdf(c.id);root.firstElementChild.appendChild(pdf);
    }
  }
  async function renderDay(c,d,records,list) {
    const area=el('tdDay');
    const own=me.id===d.caregiver_1?1:me.id===d.caregiver_2?2:0;
    const common=d.common_owner===own;
    const saved=records.find(x=>x.baby_no===own)||{};
    const a=saved.infant||{},m=saved.common_fields||{};
    area.innerHTML='<div class="card"><h3>'+d.service_day+'일차 · '+(admin()?'운영자 확인':esc(babyName(c,own)))+'</h3><div id="tdFields"></div><div id="tdReview"></div></div>';
    const fields=el('tdFields');
    if(admin()&&!d.finalized_at&&!records.length) {
      fields.innerHTML='<label>신생아 ① 담당</label><select id="tdRe1">'+options(list,d.caregiver_1)+'</select><label>신생아 ② 담당</label><select id="tdRe2">'+options(list,d.caregiver_2)+'</select><label>공통 기록 담당</label><select id="tdOwner"><option value="1" '+(d.common_owner===1?'selected':'')+'>①번</option><option value="2" '+(d.common_owner===2?'selected':'')+'>②번</option></select><button class="secondary mt" id="tdReSave">이 일차 배정 변경</button>';
      el('tdReSave').onclick=async()=>{try{await rpc('twin_dual_reassign',{p_case:c.id,p_day:d.service_day,p_first:el('tdRe1').value,p_second:el('tdRe2').value,p_owner:Number(el('tdOwner').value)});await renderCase(c);}catch(e){fail(e);}};
    } else if(!admin()&&!d.finalized_at&&own) {
      fields.innerHTML='<label>서비스 날짜</label><input id="tdDate" type="date" value="'+esc(d.service_date||todayKST())+'" '+(d.service_date?'disabled':'')+'>'+
        (common?'<div class="section-title">산모 및 공통 서비스 · 오늘 담당</div>'+
        group('① 회음절개부위(또는 수술부위)','tdInc',['열상','혈종','불편감','이상없음'],m.incision_status,true)+
        group('② 유방상태','tdBreast',['울혈','통증','이상없음'],m.breast_status,true)+
        group('③ 배뇨/배변','tdUrine',['불편감','이상없음'],m.urination_bowel_status,true)+
        group('④ 좌욕','tdSitz',['실시','미실시'],m.sitz_bath)+
        '<div class="grid">'+input('tdMeal','⑤ 식사 횟수',m.meal_count,0,3)+input('tdSnack','⑤ 간식 횟수',m.snack_count,0,1)+'</div><label>기타서비스</label><textarea id="tdOther">'+esc(m.other_service)+'</textarea>':
        '<p class="muted">오늘은 담당 아기 기록만 작성합니다.</p>')+
        '<div class="section-title">신생아 '+own+' · '+esc(babyName(c,own))+'</div><div class="grid">'+input('tdTemp','⑥ 체온(℃)',a.baby_temp,0,50,0.1)+input('tdBf','⑧ 모유수유 횟수',a.breastfeed_count)+'</div>'+
        group('⑦ 수면 양상','tdSleep',['잘잠','잘못잠'],a.sleep_status)+
        '<div class="grid">'+input('tdFc','⑨ 분유수유 횟수',a.formula_count)+input('tdMl','⑨ 회당 ml',a.formula_ml)+'</div>'+
        group('⑩ 배변 양상','tdStool',['정상변','이상변'],a.stool_status)+group('⑪ 목욕·제대관리','tdBath',['실시','미실시'],a.bath_cord_status)+
        '<label>담당 신생아 특이사항 *필수</label><textarea id="tdNotes">'+esc(saved.notes)+'</textarea><button id="tdSave" class="primary full mt">내 기록 저장</button>';
      el('tdSave').onclick=async()=>{
        const btn=el('tdSave');btn.disabled=true;
        try {
          const infant={baby_temp:num('tdTemp'),sleep_status:one('tdSleep'),breastfeed_count:num('tdBf'),formula_count:num('tdFc'),formula_ml:num('tdMl'),stool_status:one('tdStool'),bath_cord_status:one('tdBath')};
          const mother=common?{incision_status:many('tdInc'),breast_status:many('tdBreast'),urination_bowel_status:many('tdUrine'),sitz_bath:one('tdSitz'),meal_count:num('tdMeal'),snack_count:num('tdSnack'),other_service:el('tdOther').value.trim()||null}:null;
          if(!el('tdDate').value||!el('tdNotes').value.trim())throw Error('날짜와 특이사항을 확인해주세요.');
          if(!infant.sleep_status||!infant.stool_status||!infant.bath_cord_status)throw Error('아기 상태 항목을 확인해주세요.');
          if(mother&&(!mother.incision_status.length||!mother.breast_status.length||!mother.urination_bowel_status.length||!mother.sitz_bath||mother.meal_count===null||mother.snack_count===null))throw Error('산모 공통 기록을 확인해주세요.');
          const issue=typeof window.bestmomNotesContentError==='function'?window.bestmomNotesContentError(el('tdNotes').value,infant.breastfeed_count,infant.formula_count):null;
          if(issue)throw Error(issue);
          await rpc('twin_dual_save',{p_case:c.id,p_day:d.service_day,p_date:el('tdDate').value,p_baby:own,p_infant:infant,p_common:mother,p_notes:el('tdNotes').value});
          alertMsg('내 기록을 저장했습니다.');await renderCase(c);
        }catch(e){fail(e);if(el('tdSave'))el('tdSave').disabled=false;}
      };
    }
    const reviewBtn=document.createElement('button');reviewBtn.className='secondary mt';reviewBtn.textContent='두 명 작성 여부 확인 / 산모님 검토';
    fields.appendChild(reviewBtn);reviewBtn.onclick=()=>renderReview(c,d).catch(fail);
  }
  async function renderReview(c,d){
    const result=await rpc('twin_dual_review',{p_case:c.id,p_day:d.service_day});
    const root=el('tdReview');
    root.replaceChildren();
    if(!result.ready){root.textContent='아직 두 명 모두 작성하지 않았습니다.';return;}
    const labels={baby_temp:'체온',sleep_status:'수면',breastfeed_count:'모유수유 횟수',formula_count:'분유수유 횟수',formula_ml:'회당 수유량',stool_status:'배변',bath_cord_status:'목욕·제대관리',incision_status:'회음절개/수술부위',breast_status:'유방상태',urination_bowel_status:'배뇨/배변',sitz_bath:'좌욕',meal_count:'식사 횟수',snack_count:'간식 횟수',other_service:'기타서비스'};
    const line=(obj)=>Object.entries(obj||{}).map(([k,v])=>'<div>'+esc(labels[k]||k)+' : '+esc(Array.isArray(v)?v.join(', '):v??'미입력')+'</div>').join('');
    root.innerHTML='<div class="hr"></div><h3>산모님 확인용 · '+esc(result.service_date)+'</h3>'+result.entries.map(e=>'<section class="notice mt"><b>'+esc(babyName(c,e.baby_no))+' · '+esc(e.writer_name)+'</b>'+line(e.infant)+'<p>특이사항: '+esc(e.notes)+'</p>'+(e.common_fields?'<b>산모 및 공통 서비스</b>'+line(e.common_fields):'')+'</section>').join('');
    if(result.finalized_at){root.innerHTML+='<p>서명 완료 · '+esc(result.finalized_at)+'</p>';return;}
    root.innerHTML+='<p>산모님이 두 기록을 모두 확인하고 직접 서명해주세요.</p><canvas id="tdSignature" class="sigbox" style="height:180px;touch-action:none"></canvas><div class="row mt"><button id="tdClear" class="secondary">지우기</button><button id="tdSign" class="primary">서명 완료</button></div>';
    const canvas=el('tdSignature'),rect=canvas.getBoundingClientRect(),ratio=window.devicePixelRatio||1;
    canvas.width=Math.max(1,Math.round(rect.width*ratio));canvas.height=Math.max(1,Math.round(rect.height*ratio));
    const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);ctx.lineWidth=3;ctx.lineCap='round';ctx.strokeStyle='#111827';
    let drawing=false,ink=false;
    const point=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
    canvas.onpointerdown=e=>{drawing=true;canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(...point(e));};
    canvas.onpointermove=e=>{if(!drawing)return;ctx.lineTo(...point(e));ctx.stroke();ink=true;};
    canvas.onpointerup=canvas.onpointercancel=()=>{drawing=false;};
    el('tdClear').onclick=()=>{ctx.clearRect(0,0,rect.width,rect.height);ink=false;};
    el('tdSign').onclick=async()=>{
      if(!ink)return alertMsg('산모님 서명을 먼저 받아주세요.');
      if(!confirm('두 기록을 모두 확인한 산모님 서명을 저장할까요?'))return;
      el('tdSign').disabled=true;
      try{await rpc('twin_dual_finalize',{p_case:c.id,p_day:d.service_day,p_signature:canvas.toDataURL('image/png'),p_agent:navigator.userAgent,p_review:result});alertMsg('두 기록 및 산모님 서명을 완료했습니다.');await renderCase(c);}
      catch(e){fail(e);if(el('tdSign'))el('tdSign').disabled=false;}
    };
  }
  window.openCase=async function(cId,adminMode){
    try {
      const {data:c,error}=await sb.from('service_cases').select('*').eq('id',cId).single();
      if(error||!c)throw error||Error('서비스 정보를 찾지 못했습니다.');
      if(c.twin_dual_enabled)return await renderCase(c);
      await originalOpenCase(cId,adminMode);
      if(adminMode)configPanel(c);
    }catch(e){fail(e);}
  };
})();