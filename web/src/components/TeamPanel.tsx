import type { RequestStatus, TeamRequest, TeamView } from '../../../shared/team.ts';
import { HARNESS_NAMES as names } from '../logic/dialogue.ts';
import { t, teamMemberOutput, type Key } from '../logic/i18n.ts';

const requestStates: Record<RequestStatus, [Key, string]> = {
  queued: ['team.state.queued', 'queued'],
  running: ['team.state.working', 'working'],
  completed: ['team.state.done', 'done'],
  failed: ['team.state.failed', 'failed'],
};

function RequestList({ requests }: { requests: TeamRequest[] }) {
  if (!requests.length) return null;
  return <div className="team-requests">
    <h2>{t('team.requests')}</h2>
    <ul>
      {requests.slice().reverse().map(request => {
        const [label, style] = requestStates[request.status];
        return <li key={request.id} title={request.id}>
          <strong>{t(`team.request.${request.kind}`)}</strong> · {names[request.from]} → {names[request.to]}
          <p className={`team-state ${style}`}>{t(label)}</p>
          <p>{request.brief}</p>
          {request.files.length > 0 && <p><code>{request.files.join(', ')}</code></p>}
          {request.result && <p>{request.result}</p>}
        </li>;
      })}
    </ul>
  </div>;
}

export function TeamPanel({ team }: { team: TeamView }) {
  return (
    <details className="team-panel" open>
      <summary>{t('team.title')}</summary>
      <div className="team-panel-body">
        <p className="team-goal">{team.goal}</p>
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
                  {task.files.length > 0 && <p><code>{task.files.join(', ')}</code></p>}
                  {task.result && <p>{task.result}</p>}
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
