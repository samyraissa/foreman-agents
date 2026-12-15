import { detectInterferences, type MemberRoute, type RequestStatus, type TeamMember, type TeamRequest, type TeamView, type TeamWarRoom } from '../../../shared/team.ts';
import { HARNESS_NAMES as names } from '../logic/dialogue.ts';
import { requestStateText, routeText, t, teamMemberOutput, usageLine, type Key } from '../logic/i18n.ts';

const requestStates: Record<RequestStatus, [Key, string]> = {
  queued: ['team.state.queued', 'queued'],
  running: ['team.state.working', 'working'],
  completed: ['team.state.done', 'done'],
  failed: ['team.state.failed', 'failed'],
};

/** The tier and model the router chose for a turn, and why. */
function RouteTag({ route }: { route?: MemberRoute }) {
  return route ? <p className="team-route">{routeText(route)}</p> : null;
}

/** A member's latest route and what its turns cost so far. */
function MemberRoute({ member }: { member: TeamMember }) {
  return <>
    <RouteTag route={member.route} />
    {member.usage && <p className="team-usage">{usageLine(member.usage)}</p>}
  </>;
}

function RequestList({ requests }: { requests: TeamRequest[] }) {
  if (!requests.length) return null;
  return <div className="team-requests">
    <h2>{t('team.requests')}</h2>
    <ul>
      {requests.slice().reverse().map(request => {
        const [label, style] = requestStates[request.status];
        return <li key={request.id} title={request.id}>
          <strong>{t(`team.request.${request.kind}`)}</strong> · {names[request.from]} → {names[request.to]}
          <p className={`team-state ${style}`}>{requestStateText(label, request)}</p>
          <RouteTag route={request.route} />
          <p>{request.brief}</p>
          {request.files.length > 0 && <p><code>{request.files.join(', ')}</code></p>}
          {request.result && <p>{request.result}</p>}
          {request.verification && <p>{t('team.verification')} · {request.verification}</p>}
        </li>;
      })}
    </ul>
  </div>;
}

function WarRoomList({ rooms }: { rooms: TeamWarRoom[] }) {
  if (!rooms.length) return null;
  return <div className="team-war-rooms">
    {rooms.slice().reverse().map(room => (
      <section key={room.id} className={`team-war-room ${room.status}`} aria-label={t('team.warRoom')}>
        <h2>
          {t(room.status === 'open' ? 'team.warRoom.open' : 'team.warRoom')} · {t(`team.warRoom.${room.reason}`)} · {names[room.opened_by]}
          {room.status === 'resolved' && ` · ${t('team.warRoom.resolved')}`}
        </h2>
        <p><strong>{room.topic}</strong></p>
        {room.files.length > 0 && <p><code>{room.files.join(', ')}</code></p>}
        <ul className="team-war-room-notes">
          {room.notes.map((note, index) => (
            <li key={`${room.id}:${index}`}>
              <strong>{names[note.from]}</strong> · {note.stance}: {note.proposal}
            </li>
          ))}
        </ul>
        {room.decision && <p><strong>{t('team.warRoom.outcome')}</strong> · {room.decision}{room.resolved_by && ` (${names[room.resolved_by]})`}</p>}
      </section>
    ))}
  </div>;
}

export function TeamPanel({ team }: { team: TeamView }) {
  const { squad } = team;
  const taskTitles = new Map(team.tasks.map(task => [task.id, task.title]));
  const interferences = detectInterferences(team.tasks);
  return (
    <details className="team-panel" open>
      <summary>{t('team.title')}</summary>
      <div className="team-panel-body">
        <p className="team-goal">{team.goal}</p>
        {squad && <section className="team-coordination" aria-label={t('team.plan')}>
          <h2>
            {t('team.plan')} · {names[squad.coordinator]}
            {squad.plan?.revision && squad.plan.revision > 1 ? ` · ${t('team.planRevision', { n: squad.plan.revision })}` : ''}
          </h2>
          {squad.plan ? <>
            <p>{squad.plan.approach}</p>
            <p>{t('team.acceptance')} · {squad.plan.success}</p>
            {squad.plan.risks && <p>{t('team.planRisks')} · {squad.plan.risks}</p>}
            {squad.plan.revision_reason && <p>{t('team.planRevisionReason')} · {squad.plan.revision_reason}</p>}
            {squad.plan.brainstorm_ids.length > 0 && <p>{t('team.planBrainstorm')}</p>}
          </> : <p>{t('team.planning')}</p>}
        </section>}
        {squad?.war_rooms && <WarRoomList rooms={squad.war_rooms} />}
        <div className="team-columns">
          <section>
            <h2>{t('team.members')}</h2>
            <ul>
              {team.members.map(member => {
                const output = teamMemberOutput(member);
                return (
                  <li key={member.id}>
                    <strong>{names[member.id]}</strong>{' '}
                    <span className={`team-state ${member.status}`}>{t(`team.state.${member.status}`)}</span>
                    <MemberRoute member={member} />
                    {output && <details><summary>{t('team.output')}</summary><p>{output}</p></details>}
                  </li>
                );
              })}
            </ul>
          </section>
          <section>
            <h2>{t('team.tasks')}</h2>
            {team.tasks.length === 0 && <p className="team-empty">{t('team.noTasks')}</p>}
            <ul>
              {team.tasks.map(task => (
                <li key={task.id}>
                  <strong>{task.title}</strong>
                  <p className={`team-state ${task.status}`}>{t(`team.state.${task.status}`)}{task.owner && ` · ${names[task.owner]}`}</p>
                  <RouteTag route={task.route} />
                  {task.files.length > 0 && <p><code>{task.files.join(', ')}</code></p>}
                  {task.progress && task.status !== 'done' && <p>{t('team.progress')} · {task.progress}</p>}
                  {task.acceptance && <p>{t('team.acceptance')} · {task.acceptance}</p>}
                  {!!task.after?.length && <p>{t('team.dependencies')} · {task.after.map(id => taskTitles.get(id)).filter(Boolean).join(', ')}</p>}
                  {interferences.filter(item => item.tasks[0] === task.id || item.tasks[1] === task.id).map((item, idx) => {
                    const otherIdx = item.tasks[0] === task.id ? 1 : 0;
                    const who = item.owners[otherIdx] ? names[item.owners[otherIdx]!] : t('team.unassigned');
                    return <p key={`${item.kind}:${idx}`} className="team-interference">{t(`team.interference.${item.kind}`, { who, task: item.titles[otherIdx] })}</p>;
                  })}
                  {task.result && <p>{task.result}</p>}
                  {task.verification && <p>{t('team.verification')} · {task.verification}</p>}
                </li>
              ))}
            </ul>
            <RequestList requests={team.requests ?? []} />
          </section>
          <section>
            <h2>{t('team.messages')}</h2>
            {team.messages.length === 0 && <p className="team-empty">{t('team.noMessages')}</p>}
            <ul aria-live="polite" aria-relevant="additions">
              {team.messages.slice(-30).reverse().map(message => (
                <li key={message.id}>
                  <strong>{names[message.from]} → {message.to === 'all' ? t('team.everyone') : names[message.to]}</strong>
                  <p>{message.text}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </details>
  );
}
