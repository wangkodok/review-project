(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const icon = (name) => {
    const img = el("img");
    img.src = "assets/" + name + ".svg";
    img.alt = "";
    return img;
  };
  const key = "sseullae.food-diary.prototype.v1";
  const weekday = ["월", "화", "수", "목", "금", "토", "일"];
  const pad = (n) => String(n).padStart(2, "0");
  const dateKey = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
  const asDate = (s) => new Date(s + "T12:00:00");
  const offset = (s, days) => {
    const d = asDate(s);
    d.setDate(d.getDate() + days);
    return dateKey(d);
  };
  const dateText = (s, options) => asDate(s).toLocaleDateString("ko-KR", options);
  const empty = () => ({meals: [], tasks: []});
  let selected = dateKey(new Date());
  let month = selected.slice(0, 7) + "-01";
  let view = "day";
  let editing = null;
  let photo = "";
  let photoVersion = 0;
  const sample = { [selected]: {
    meals: [
      {id:"sample-a",kind:"아침",time:"08:10",name:"딸기 요거트",memo:"딸기와 그래놀라를 듬뿍.",photo:"assets/yogurt.webp"},
      {id:"sample-b",kind:"점심",time:"12:30",name:"버섯 덮밥",memo:"구운 버섯 향이 좋았다.",photo:"assets/rice.webp"}
    ],
    tasks: ["아침 식사 기록하기", "저녁 장보기", "내일 도시락 준비하기"].map((name,i) => ({id:"sample-"+i,name,done:i===0}))
  }};
  let days = sample;
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) days = JSON.parse(stored);
    else localStorage.setItem(key, JSON.stringify(sample));
  } catch {
    $("notice").textContent = "브라우저 저장소를 열 수 없습니다. 저장 권한을 확인해 주세요.";
  }
  function commit(change) {
    const next = structuredClone(days);
    next[selected] ??= empty();
    change(next[selected]);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch {
      const message = "저장하지 못했습니다. 브라우저 저장 공간 또는 권한을 확인해 주세요.";
      ($("editor").open ? $("form-error") : $("notice")).textContent = message;
      return false;
    }
    days = next;
    $("notice").textContent = "";
    render();
    return true;
  }
  const day = () => days[selected] ?? empty();
  const nextKind = () => ["아침","점심","저녁"].find((k) => !day().meals.some((m) => m.kind === k)) ?? "간식";
  function switchView(name) {
    view = name;
    if (view === "calendar") month = selected.slice(0,7) + "-01";
    render();
    window.scrollTo(0,0);
  }
  function pick(s) { selected = s; switchView("day"); }
  function diary() {
    $("date-label").textContent = dateText(selected,{month:"long",day:"numeric",weekday:"long"});
    $("month-label").textContent = dateText(selected,{year:"numeric",month:"long"});
    const monday = offset(selected, -((asDate(selected).getDay()+6)%7));
    $("week").replaceChildren(...weekday.map((w,i) => {
      const s = offset(monday,i), b = el("button","weekday");
      b.setAttribute("aria-pressed",String(s===selected));
      b.setAttribute("aria-label",dateText(s,{month:"long",day:"numeric",weekday:"long"}));
      b.append(el("span","",w),el("b","",String(asDate(s).getDate())));
      b.onclick = () => {selected=s;render(); $("week").children[i].focus();};
      return b;
    }));
    const {meals,tasks} = day();
    $("meals").replaceChildren(...meals.slice().sort((a,b)=>a.time.localeCompare(b.time)).map((m) => {
      const b = el("button","meal"), copy = el("span","meal-copy");
      let img;
      if (m.photo) { img=el("img","photo"); img.alt=""; img.src=m.photo; }
      else { img=el("span","photo no-photo"); img.append(icon("utensils")); }
      copy.append(el("span","meta",m.kind+" · "+m.time),el("strong","",m.name));
      if (m.memo) copy.append(el("span","note",m.memo));
      b.append(img,copy);
      b.onclick=()=>openEditor("meal",m);
      return b;
    }));
    if (!meals.length) $("meals").append(el("p","empty","아직 기록한 식사가 없어요."));
    $("next-meal").lastElementChild.textContent = nextKind()+" 기록하기";
    const done=tasks.filter(t=>t.done).length;
    $("progress-label").textContent=done+"/"+tasks.length+" 완료";
    $("progress").max=tasks.length||1;
    $("progress").value=done;
    $("tasks").replaceChildren(...tasks.map((t,i)=>{
      const li=el("li"), label=el("label"), checkbox=el("input");
      checkbox.type="checkbox"; checkbox.checked=t.done;
      checkbox.onchange=()=>{
        const ok=commit(d=>{d.tasks.find(x=>x.id===t.id).done=checkbox.checked;});
        if(!ok) checkbox.checked=t.done;
        $("tasks").children[i].querySelector("input").focus();
      };
      label.append(checkbox,el("span","",t.name));
      const edit=el("button","icon edit-task");
      edit.title=t.name+" 수정"; edit.setAttribute("aria-label",edit.title);
      edit.append(icon("pencil")); edit.onclick=()=>openEditor("task",t);
      li.append(label,edit); return li;
    }));
    if (!tasks.length) $("tasks").append(el("li","empty","아직 등록한 할 일이 없어요."));
  }
  function calendar() {
    $("calendar-title").textContent=dateText(month,{year:"numeric",month:"long"});
    const grid=$("grid"), first=asDate(month);
    grid.replaceChildren(...weekday.map(w=>el("span","",w)));
    for(let i=0;i<(first.getDay()+6)%7;i++) grid.append(el("span"));
    for(let s=month; s.slice(0,7)===month.slice(0,7); s=offset(s,1)) {
      const b=el("button","",String(asDate(s).getDate())), data=days[s];
      b.setAttribute("aria-pressed",String(s===selected));
      b.setAttribute("aria-label",s+(data&&(data.meals.length||data.tasks.length)?" 기록 있음":""));
      if(data&&(data.meals.length||data.tasks.length)) b.append(el("i"));
      b.onclick=()=>pick(s); grid.append(b);
    }
  }
  function archive() {
    const dates=Object.keys(days).filter(s=>days[s].meals.length||days[s].tasks.length).sort().reverse();
    $("history").replaceChildren(...dates.map(s=>{
      const b=el("button","archive-row"), data=days[s];
      b.append(el("strong","",dateText(s,{year:"numeric",month:"short",day:"numeric"})),el("span","","식사 "+data.meals.length+" · 할 일 "+data.tasks.length),icon("right"));
      b.onclick=()=>pick(s); return b;
    }));
    if (!dates.length) $("history").append(el("p","empty","저장된 기록이 없어요."));
  }
  function render() {
    for(const name of ["day","calendar","archive"]) $(name).hidden=view!==name;
    for(const b of document.querySelectorAll("[data-view]")) {
      if(b.dataset.view===view) b.setAttribute("aria-current","page");
      else b.removeAttribute("aria-current");
    }
    if(view==="day") diary(); else if(view==="calendar") calendar(); else archive();
  }
  function setPhoto(value) {
    photo=value; $("photo-view").hidden=!value;
    if(value) $("preview").src=value; else $("preview").removeAttribute("src");
  }
  function openEditor(type,item) {
    editing={type,id:item?.id};
    photoVersion++;
    $("entry-form").reset(); $("form-error").textContent=""; $("save").disabled=false;
    const meal=type==="meal";
    $("editor-title").textContent=meal?(item?"식사 수정":"식사 기록"):(item?"할 일 수정":"할 일 추가");
    $("food-fields").hidden=!meal; $("task-fields").hidden=meal; $("delete").hidden=!item;
    $("kind").value=meal&&item?item.kind:nextKind();
    const now=new Date();
    $("time").value=meal&&item?item.time:pad(now.getHours())+":"+pad(now.getMinutes());
    $("food-name").value=meal&&item?item.name:""; $("memo").value=item?.memo||"";
    $("task-name").value=!meal&&item?item.name:""; setPhoto(item?.photo||"");
    $("editor").showModal(); $(meal?"food-name":"task-name").focus();
  }
  $("photo").onchange=async()=>{
    const file=$("photo").files[0]; if(!file)return;
    const version=++photoVersion, url=URL.createObjectURL(file);
    $("save").disabled=true; $("form-error").textContent="";
    try {
      const img=new Image(); img.src=url; await img.decode();
      if(version!==photoVersion)return;
      const canvas=el("canvas"), scale=Math.min(1,800/Math.max(img.width,img.height));
      canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      setPhoto(canvas.toDataURL("image/jpeg",.78));
    } catch {
      if(version===photoVersion) $("form-error").textContent="이 브라우저가 읽을 수 없는 사진입니다. 다른 사진을 선택해 주세요.";
    } finally {
      URL.revokeObjectURL(url);
      if(version===photoVersion) $("save").disabled=false;
    }
  };
  $("clear-photo").onclick=()=>{photoVersion++;setPhoto("");$("photo").value="";$("save").disabled=false;};
  $("entry-form").onsubmit=e=>{
    e.preventDefault(); if($("save").disabled)return;
    const meal=editing.type==="meal", input=$(meal?"food-name":"task-name"), name=input.value.trim();
    if(!name|| (meal&&!$("time").value)){
      $("form-error").textContent=!name?(meal?"메뉴를 입력해 주세요.":"할 일을 입력해 주세요."):"식사 시간을 입력해 주세요.";
      (!name?input:$("time")).focus();return;
    }
    const ok=commit(d=>{
      const list=meal?d.meals:d.tasks, i=list.findIndex(x=>x.id===editing.id);
      const entry={id:editing.id||crypto.randomUUID(),name,...(meal?{kind:$("kind").value,time:$("time").value,memo:$("memo").value.trim(),photo}:{done:list[i]?.done||false})};
      if(i<0)list.push(entry);else list[i]=entry;
    });
    if(ok)$("editor").close();
  };
  $("delete").onclick=()=>{
    if(!window.confirm("이 기록을 삭제할까요?"))return;
    if(commit(d=>{const prop=editing.type==="meal"?"meals":"tasks";d[prop]=d[prop].filter(x=>x.id!==editing.id);}))$("editor").close();
  };
  $("close").onclick=()=>$("editor").close();
  $("editor").onclose=()=>{photoVersion++;setPhoto("");editing=null;};
  $("new-meal").onclick=$("next-meal").onclick=()=>openEditor("meal");
  $("new-task").onclick=()=>openEditor("task");
  $("prev-week").onclick=()=>pick(offset(selected,-7)); $("next-week").onclick=()=>pick(offset(selected,7));
  $("today").onclick=()=>pick(dateKey(new Date()));
  for(const [id,n] of [["prev-month",-1],["next-month",1]]) $(id).onclick=()=>{
    const d=asDate(month);d.setMonth(d.getMonth()+n);month=dateKey(d);calendar();
  };
  for(const b of document.querySelectorAll("[data-view]")) b.onclick=()=>b.dataset.view==="day"?pick(dateKey(new Date())):switchView(b.dataset.view);
  document.querySelector(".brand").onclick=e=>{e.preventDefault();pick(dateKey(new Date()));};
  render();
})();
