import { useState } from 'react';
import { detectInterferences, type Harness, type TaskInterference, type TeamTask, type TeamView } from '../../../../shared/team.ts';
import { HARNESS_NAMES as names } from '../../logic/dialogue.ts';
import { t } from '../../logic/i18n.ts';
import { colorOf } from '../../logic/model.ts';

function interferenceLabel(item: TaskInterference, selfId: string): string {
  const otherIndex = item.tasks[0] === selfId ? 1 : 0;
  const otherTitle = item.titles[otherIndex];
  const otherOwner = item.owners[otherIndex];
  const who = otherOwner ? names[otherOwner] : t('team.unassigned');
  const scope = item.files.length ? ` (${item.files.join(', ')})` : '';
  return t(`team.interference.${item.kind}`, { who, task: otherTitle }) + scope;
}

function KanbanCard({ task, interferences }: { task: TeamTask; interferences: TaskInterference[] }) {
  const mine = interferences.filter(item => item.tasks[0] === task.id || item.tasks[1] === task.id);
  return (
    <li className={`sb-card ${task.status}`}>
      <div className="sb-card-top">
        <strong>{task.title}</strong>
      </div>
      <div className="sb-owner">
        {task.owner
          ? <><i className="sb-dot" style={{ background: colorOf({ key: task.owner }) }} /><span>{names[task.owner]}</span></>
          : <span className="sb-unassigned">{t('team.unassigned')}</span>}
      </div>
      {task.files.length > 0 && <div className="sb-files"><code>{task.files.join(', ')}</code></div>}
      {task.progress && task.status !== 'done' && <div className="sb-progress">▸ {task.progress}</div>}
      {task.verification && task.status === 'done' && <div className="sb-verify">✓ {task.verification}</div>}
      {mine.length > 0 && (
        <div className="sb-interferences">
          {mine.map((item, idx) => (
            <span key={`${item.kind}:${item.tasks[0]}:${item.tasks[1]}:${idx}`} className={`sb-if ${item.kind}`}>
              {interferenceLabel(item, task.id)}
            </span>
          ))}
        </div>
      )}
    </li>
  );
}

/** Pixel-art wall board inside the Pixel Office: Brainstorm planning, Team Consensus, Live Kanban with owners & interferences, and Peer Radar. */
export function SquadBoard({ team }: { team: TeamView }) {
  const [open, setOpen] = useState(true);
  const { squad } = team;
  const plan = squad?.plan;
  const openWarRoom = squad?.war_rooms?.find(room => room.status === 'open');
  const interferences = detectInterferences(team.tasks);

  const liveMembers = team.members.filter(member => member.status !== 'failed');
  const votes = new Map((plan?.consensus ?? []).map(entry => [entry.member, entry]));
  const agreedCount = liveMembers.filter(member => votes.get(member.id)?.status === 'agreed').length;
  const concernVotes = (plan?.consensus ?? []).filter(entry => entry.status === 'concern');

  const linkedIds = new Set(plan?.brainstorm_ids ?? []);
  const brainstorms = (team.requests ?? []).filter(request =>
    request.kind === 'brainstorm' && request.status === 'completed' && (!linkedIds.size || linkedIds.has(request.id)));

  const openTasks = team.tasks.filter(task => task.status === 'open');
  const claimedTasks = team.tasks.filter(task => task.status === 'claimed');
  const doneTasks = team.tasks.filter(task => task.status === 'done');
  const cancelledTasks = team.tasks.filter(task => task.status === 'cancelled');

  const focusOf = (id: Harness): string => {
    const claimed = claimedTasks.find(task => task.owner === id);
    if (claimed) return claimed.progress ? `${claimed.title} · ${claimed.progress}` : claimed.title;
    const req = (team.requests ?? []).find(request => request.to === id && (request.status === 'running' || request.status === 'queued'));
    if (req) return `${t(`team.request.${req.kind}`)} · ${req.brief}`;
    return t(`team.state.${team.members.find(member => member.id === id)?.status ?? 'idle'}`);
  };

  return (
    <aside className={`squad-board${open ? ' open' : ''}`} aria-label={t('squadBoard.title')}>
      <div className="sb-head">
        <button type="button" className="sb-toggle" onClick={() => setOpen(v => !v)} aria-expanded={open}>
          <span className="sb-title">{t('squadBoard.title')}</span>
          {plan && (
            <span className={`sb-pill ${concernVotes.length ? 'concern' : agreedCount === liveMembers.length && liveMembers.length ? 'ok' : ''}`}>
              {concernVotes.length
                ? t('team.consensus.concerns', { n: concernVotes.length })
                : t('team.consensus.count', { a: agreedCount, total: liveMembers.length })}
            </span>
          )}
          <span className="sb-pill">{openTasks.length} / {claimedTasks.length} / {doneTasks.length}</span>
          {openWarRoom && <span className="sb-pill war">{t('team.warRoom.open')}</span>}
          <span className="sb-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
        </button>
      </div>
      {open && (
        <div className="sb-body">
          <section className="sb-section sb-plan">
            <div className="sb-subhead">
              <h3>
                {t('squadBoard.planning')}
                {squad && ` · ${names[squad.coordinator]}`}
                {plan?.revision && plan.revision > 1 ? ` · ${t('team.planRevision', { n: plan.revision })}` : ''}
              </h3>
              {interferences.length > 0 && (
                <span className="sb-pill warn">{t('team.interference.count', { n: interferences.length })}</span>
              )}
            </div>
            {plan ? (
              <>
                <p className="sb-approach">{plan.approach}</p>
                <p className="sb-meta"><b>{t('team.acceptance')}:</b> {plan.success}</p>
                {plan.risks && <p className="sb-meta"><b>{t('team.planRisks')}:</b> {plan.risks}</p>}
              </>
            ) : <p className="sb-empty">{t('team.planning')}</p>}

            {brainstorms.length > 0 && (
              <div className="sb-brainstorms">
                <h4>{t('squadBoard.brainstorm')}</h4>
                <ul>
                  {brainstorms.map(idea => (
                    <li key={idea.id}>
                      <i className="sb-dot" style={{ background: colorOf({ key: idea.to }) }} />
                      <b>{names[idea.to]}:</b> {idea.result}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {plan && (
              <div className="sb-consensus">
                <h4>{t('team.consensus.title')}</h4>
                <div className="sb-consensus-list">
                  {team.members.map(member => {
                    const vote = votes.get(member.id);
                    const cls = vote?.status ?? 'pending';
                    return (
                      <span key={member.id} className={`sb-vote ${cls}`} title={vote?.note}>
                        <i className="sb-dot" style={{ background: colorOf({ key: member.id }) }} />
                        {names[member.id]} · {t(`team.consensus.${cls}`)}
                      </span>
                    );
                  })}
                </div>
                {concernVotes.map(vote => (
                  <p key={vote.member} className="sb-concern-note">
                    ⚠ <b>{names[vote.member]}:</b> {vote.note ?? t('team.consensus.concern')}
                  </p>
                ))}
              </div>
            )}

            {openWarRoom && (
              <div className="sb-war-banner">
                <b>{t('team.warRoom.open')} · {t(`team.warRoom.${openWarRoom.reason}`)}:</b> {openWarRoom.topic}
              </div>
            )}
          </section>

          <section className="sb-section">
            <div className="sb-subhead">
              <h3>{t('squadBoard.kanban')}</h3>
            </div>
            <div className="sb-kanban">
              <div className="sb-col">
                <h4>{t('team.state.open')} <span>({openTasks.length})</span></h4>
                <ul>
                  {openTasks.length ? openTasks.map(task => <KanbanCard key={task.id} task={task} interferences={interferences} />)
                    : <li className="sb-empty">—</li>}
                </ul>
              </div>
              <div className="sb-col">
                <h4>{t('team.state.claimed')} <span>({claimedTasks.length})</span></h4>
                <ul>
                  {claimedTasks.length ? claimedTasks.map(task => <KanbanCard key={task.id} task={task} interferences={interferences} />)
                    : <li className="sb-empty">—</li>}
                </ul>
              </div>
              <div className="sb-col">
                <h4>{t('team.state.done')} <span>({doneTasks.length})</span></h4>
                <ul>
                  {doneTasks.length ? doneTasks.map(task => <KanbanCard key={task.id} task={task} interferences={interferences} />)
                    : <li className="sb-empty">—</li>}
                </ul>
              </div>
            </div>
            {cancelledTasks.length > 0 && (
              <p className="sb-cancelled">
                {t('team.state.cancelled')}: {cancelledTasks.map(task => task.title).join(', ')}
              </p>
            )}
          </section>

          <section className="sb-section sb-radar">
            <div className="sb-subhead">
              <h3>{t('squadBoard.radar')}</h3>
            </div>
            <ul>
              {team.members.map(member => (
                <li key={member.id}>
                  <i className="sb-dot" style={{ background: colorOf({ key: member.id }) }} />
                  <b>{names[member.id]}</b>
                  <span className={`sb-mstate ${member.status}`}>{t(`team.state.${member.status}`)}</span>
                  <span className="sb-focus">{focusOf(member.id)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </aside>
  );
}
