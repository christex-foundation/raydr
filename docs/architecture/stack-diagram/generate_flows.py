import re
T=open('/Users/saidubundukamara/.claude/skills/stack-diagram/assets/template.html').read()
HEAD=T[:T.index('<div class="page">')]
TAIL=T[T.index('</body>'):]
MARK='''<defs><marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="context-stroke"/></marker></defs>'''
def node(cx,top,icon,name,role):
    return f'<div class="node" style="left:{cx-66}px;top:{top}px"><div class="tile"><img src="%%ICON_{icon}%%" alt=""></div><div class="name"><span>{name}</span></div><div class="role"><span>{role}</span></div></div>\n'
def group(cls,l,t,w,h,icon,label):
    return f'<div class="group {cls}" style="left:{l}px; top:{t}px; width:{w}px; height:{h}px;"><div class="g-label">'+(f'<img class="lt" src="%%ICON_{icon}%%" alt=""><img class="dk" src="%%ICON_{icon}_dark%%" alt="">' if icon in ('vercel','mastra','github') else f'<img src="%%ICON_{icon}%%" alt="">')+f'{label}</div></div>\n'
def edge(cls,d,label=None,x=0,y=0,anchor='middle'):
    s=f'<path class="{cls}" d="{d}" marker-end="url(#ar)"/>'
    if label:
        a=' a' if cls=='e' else ''
        s+=f'<text class="el{a}" x="{x}" y="{y}" text-anchor="{anchor}">{label}</text>'
    return s+'\n'
def page(title,kicker,lede,W,H,groups,edges,nodes,legend,extra=''):
    h=HEAD.replace('width: 1000px; height: 540px;',f'width: {W}px; height: {H}px;').replace('width:1000px; height:540px;',f'width:{W}px; height:{H}px;').replace('<title><!-- TITLE --></title>',f'<title>{title}</title>')
    h=h.replace('</style>','''.map { margin-top: var(--space-lg); border-collapse: collapse; font-family: var(--font-mono); font-size: 11px; color: var(--color-ink-2); }
.map th, .map td { text-align:left; padding:6px 16px 6px 0; border-bottom:1px solid var(--color-rule-2); letter-spacing:0.04em; }
.map th { color: var(--color-muted); font-weight:500; }
</style>''')
    return h+f'''<div class="page">
<header class="head"><div><div class="kicker">{kicker}</div><h1>{title}</h1></div><p class="lede">{lede}</p></header>
<div class="scroller"><div class="canvas">
{''.join(groups)}<svg class="edges" viewBox="0 0 {W} {H}" aria-hidden="true">{MARK}
{''.join(edges)}</svg>
{''.join(nodes)}</div></div>
<div class="legend">{legend}</div>
{extra}
<div class="foot"><span>Raydr · from the code on main and the agent registry, December 2026</span><span>icons: svgl / devicon / Lucide · made with <a href="https://github.com/caru-ini/stack-diagram" target="_blank" rel="noopener">stack-diagram</a></span></div>
</div>
'''+TAIL

# ---------- 1. user flow (swimlanes) ----------
c=lambda i:110+140*(i-1)
T1,T2,T3,T4=110,330,550,770
W=1620
lanes=[group('gb',20,T1-60,1580,210,'person','Contributor'),
       group('gb',20,T2-60,1580,210,'person','Project owner'),
       group('ga',20,T3-60,1580,210,'sparkles','Raydr AI · Mastra agents'),
       group('gb',20,T4-60,1580,210,'scale','Admins &amp; funders')]
N=[node(c(7),T1,'search','Pick a task','community matches'),
   node(c(8),T1,'pr','Ship the work','pr or non-code'),
   node(c(9),T1,'badge','Verified record','public portfolio'),
   node(c(1),T2,'login','Sign in','oauth · magic link'),
   node(c(2),T2,'folderplus','Register project','onboarding wizard'),
   node(c(3),T2,'github','Connect GitHub','install github app'),
   node(c(4),T2,'send','Submit','for admission'),
   node(c(5),T2,'map','Plan milestones','business roadmap'),
   node(c(6),T2,'listchecks','Accept tasks','proposed → open'),
   node(c(8),T2,'checkcheck','Accept work','verify contribution'),
   node(c(10),T2,'download','Confirm &amp; export','manual dpga submit'),
   node(c(11),T2,'search','Ask the assistant','about this project'),
   node(c(4),T3,'shield','Eligibility screen','compliance agent'),
   node(c(5),T3,'gauge','Readiness check','dpg rules if chosen'),
   node(c(6),T3,'wrench','Task roadmap','engineering agent'),
   node(c(7),T3,'users','Task matching','community agent'),
   node(c(8),T3,'coins','Milestone drafts','funding agent'),
   node(c(9),T3,'filecheck','Evidence review','funding agent'),
   node(c(10),T3,'filetext','Application draft','application agent'),
   node(c(11),T3,'route','Project assistant','assistant agent'),
   node(c(3),T3,'compass','Business roadmap','business agent'),
   node(c(4),T4,'gavel','Admission decision','admin · step-up mfa'),
   node(c(8),T4,'handshake','Propose funding','verified funder'),
   node(c(9),T4,'signature','Approve agreement','funder + owner'),
   node(c(10),T4,'clipboard','Review milestone','human approves')]
m=lambda T:T+30
E=[edge('e',f'M{c(1)+34} {m(T2)} H{c(2)-34}'),
   edge('e',f'M{c(2)+34} {m(T2)} H{c(3)-34}'),
   edge('e',f'M{c(3)+34} {m(T2)} H{c(4)-34}'),
   edge('e',f'M{c(4)} {T2+106} V{T3-6}','outbox job',c(4)+10,T2+132,'start'),
   edge('n dash',f'M{c(4)} {T3+106} V{T4-6}','report',c(4)+10,T3+132,'start'),
   edge('e',f'M{c(4)+34} {m(T4)} H{c(5)} V{T3+106}','approve',c(4)+88,m(T4)-8),
   edge('e',f'M{c(5)+34} {m(T3)} H{c(6)-34}'),
   edge('n',f'M{c(4)-34} {m(T4)} H{c(3)} V{T3+106}','approve',c(3)+10,T3+132,'start'),
   edge('n dash',f'M{c(3)} {T3-6} V{T3-30} H{c(5)-15} V{T2+106}','ideas',c(3)+70,T3-36),
   edge('n dash',f'M{c(6)} {T3-6} V{T2+106}','proposed',c(6)+10,T2+132,'start'),
   edge('n',f'M{c(6)+34} {m(T2)} H{c(7)-15} V{T3-6}','open',c(6)+78,m(T2)-8),
   edge('n dash',f'M{c(7)+15} {T3-6} V{T1+106}','match',c(7)+25,T1+132,'start'),
   edge('n',f'M{c(7)+34} {m(T1)} H{c(8)-34}'),
   edge('n',f'M{c(8)} {T1+106} V{T2-6}','review',c(8)+10,T1+132,'start'),
   edge('n',f'M{c(8)+34} {m(T2)} H{c(9)} V{T1+106}','verified',c(8)+70,m(T2)-8),
   edge('n',f'M{c(8)} {T4-6} V{T3+106}','proposal',c(8)-10,T3+132,'end'),
   edge('n dash',f'M{c(8)+24} {T3+106} V{T4-36} H{c(9)-20} V{T4-6}','draft',c(8)+34,T4-44,'start'),
   edge('n dash',f'M{c(9)+20} {T3+106} V{T4-50} H{c(10)-20} V{T4-6}','advice',c(9)+30,T3+132,'start'),
   edge('n',f'M{c(9)+34} {m(T4)} H{c(10)-34}'),
   edge('n',f'M{c(10)} {T4-6} V{T3+106}','approved',c(10)+10,T4-14,'start'),
   edge('n',f'M{c(9)} {T4-6} V{T3+106}','evidence',c(9)+8,T4-14,'start'),
   edge('n',f'M{c(5)} {T3-6} V{T3-22} H{c(10)-20} V{T3-6}','every run',c(5)+10,T3-28,'start'),
   edge('n dash',f'M{c(10)} {T3-6} V{T2+106}','answers',c(10)+10,T2+132,'start'),
   edge('n',f'M{c(11)-15} {T2+106} V{T3-6}','ask',c(11)-25,T2+132,'end'),
   edge('n dash',f'M{c(11)+15} {T3-6} V{T2+106}','answers',c(11)+25,T2+132,'start')]
leg='<span><span class="sw"></span>admission path</span><span><span class="sw n"></span>hand-off</span><span><span class="sw n dash"></span>ai proposal · a human confirms</span>'
open('userflow.draft.html','w').write(page('Raydr: user flow','raydr / user flow / 2026-12',
  'One company from sign-in to a verified contribution, and to a DPG application when it plans one. AI agents only propose; owners, admins and funders make every decision.',
  W,950,lanes,E,N,leg))

# ---------- 2. agent communication ----------
A,B,C=120,360,600
W=1720
ag=[610,750,890,1030,1170,1310,1450]
G=[group('gb',170,A-60,180,210,'vercel','Vercel'),
   group('ga',520,A-60,1020,C+150-(A-60),'mastra','Node worker · Mastra')]
N=[node(100,A,'person','User','owner or maintainer'),
   node(260,A,'nextjs','Next.js','web app · outbox'),
   node(430,A,'upstash','Upstash Redis','bullmq queue'),
   node(890,A,'route','Job processors','event → one service'),
   node(1620,A,'claude','Claude','fast + reasoning'),
   node(ag[0],B,'shield','Compliance','screen · assess'),
   node(ag[1],B,'wrench','Engineering','gap guidance · tasks'),
   node(ag[2],B,'users','Community','match explanations'),
   node(ag[3],B,'coins','Funding','milestones · reviews'),
   node(ag[4],B,'filetext','Application','dpg form answers'),
   node(ag[5],B,'compass','Business','roadmap ideas'),
   node(ag[6],B,'search','Assistant','project questions'),
   node(430,C,'neon','Neon Postgres','records · outbox'),
   node(610,C,'layers','Domain services','business rules'),
   node(890,C,'plug','Agent tools','allowlisted'),
   node(1170,C,'lock','Guardrails','limits · kill switch')]
E=[edge('e',f'M134 {A+30} H224','ask',179,A+22),
   edge('e',f'M294 {A+30} H394','event',344,A+22),
   edge('e',f'M466 {A+30} H854','bullmq job',660,A+22),
   edge('e',f'M926 {A+30} H1584','llm calls',1400,A+22)]
for x in ag:
    E.append(edge('n',f'M890 {A+106} V330 H{x} V{B-6}' if x!=890 else f'M890 {A+106} V{B-6}'))
E.append(f'<text class="el" x="900" y="290">routes</text>\n')
for x in ag:
    if x!=890: E.append(f'<path class="n" d="M{x} {B+106} V540 H890"/>\n')
E.append(edge('n',f'M890 {B+106} V{C-6}','tool calls',960,532))
E+=[edge('n',f'M856 {C+30} H646','services only',751,C+22),
    edge('n',f'M576 {C+30} H466','repos',521,C+22),
    edge('n',f'M430 {C-6} V{A+106}','outbox relay',420,410,'end'),
    edge('n dash',f'M1134 {C+30} H926','enforce',1030,C+22)]
leg='<span><span class="sw"></span>event to agent</span><span><span class="sw n"></span>invocation / data</span><span><span class="sw n dash"></span>policy enforcement</span>'
rows=[('project.submitted','Compliance','eligibility screening report, then a preliminary check'),
      ('project.approved · repository.sync','Compliance','readiness check; DPG rules only when the company plans to apply'),
      ('assessment.updated','Engineering · Application','gap tasks (PROPOSED) · answer drafts'),
      ('roadmap.suggestions_requested','Business','why playbook entries fit, plus up to three ideas'),
      ('matches.explain_requested','Community','one-line match explanations'),
      ('funding.draft_requested · milestone.evidence_submitted','Funding','milestone drafts · evidence review'),
      ('task.accepted · milestone.approved','Application','rules re-run · refreshed answers'),
      ('assistant.requested','Assistant','answers citing the assessment and roadmap')]
tbl='<table class="map"><tr><th>domain event (outbox → bullmq)</th><th>agent</th><th>output, never a decision</th></tr>'+''.join(f'<tr><td>{a}</td><td>{b}</td><td>{d}</td></tr>' for a,b,d in rows)+'</table>'
open('agents.draft.html','w').write(page('Raydr: how the agents communicate','raydr / agents / 2026-12',
  'Agents never touch the database. They act through allowlisted tools that call domain services as an agent actor, and they can only propose.',
  W,790,G,E,N,leg,tbl))
