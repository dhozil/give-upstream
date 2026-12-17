"""Test-only VM fixtures."""
import json
import re
from pathlib import Path
from contextlib import ExitStack
from hashlib import sha1
import local_vm
from gltest.direct import VMContext, create_address, deploy_contract

ROOT = Path(__file__).parents[1]
LIBS = {'zod': 'colinhacks/zod', 'date-fns': 'date-fns/date-fns',
        'nanoid': 'ai/nanoid', 'ky': 'sindresorhus/ky'}
APPS = ['orbit/console', 'formkit/editor', 'relay/desktop', 'fjord/studio', 'mono/inbox',
        'paper/notes', 'nest/calendar', 'folio/pages', 'pulse/status']
PINS = {app: sha1(app.encode()).hexdigest() for app in APPS}
SNIPPETS = {'zod': ("{ z }", 'export const user = z.object({ email: z.string().email() })'),
            'date-fns': ('{ format }', "export const displayDate = date => format(date, 'MMM d')"),
            'nanoid': ('{ nanoid }', 'export const newItem = text => ({ id: nanoid(), text })'),
            'ky': ('ky', "export const getUser = id => ky.get('/users/' + id).json()")}
UNIT = 10**18


def address(label):
    return '0x' + create_address(label).hex()


class Round:
    def __init__(self):
        self.context = ExitStack()
        self.vm = VMContext()
        self.vm.sender = create_address('sponsor')
        self.vm.origin = self.vm.sender
        self.context.enter_context(self.vm.activate())
        self.contract = deploy_contract(ROOT / 'contracts/give_upstream.py', self.vm, sdk_version='v0.6.0-rc19')
        self.start = self.vm.snapshot()
        self.reset()

    def reset(self, amount=12000, title='Developer tools', seed=True):
        if type(amount) is not int or not 1 <= amount <= 1000000 or not isinstance(title, str) or not 1 <= len(title.strip()) <= 48:
            raise ValueError('Use a name and a whole amount from 1 to 1,000,000 GEN.')
        self.vm.revert(self.start)
        self.vm._test_transfers.clear()
        self.order = []
        self.vm._captured_validators.clear()
        self.title = title.strip()
        self.vm.value = amount * UNIT
        self.contract.open_round(LIBS, PINS, 168, 48)
        self.vm.value = 0
        for package in LIBS:
            self.vm.sender = create_address(package)
            self.vm.clear_mocks()
            marker = 'give-upstream ' + package + ' ' + address(package)
            self.registry(package)
            self.vm.mock_web(r'/main/.give-upstream$', {'status': 200, 'body': marker.encode()})
            self.contract.register(package)
        if seed:
            for i, package in enumerate(LIBS):
                for n in range([5, 3, 2, 2][i]):
                    self.submit(package, APPS[(i * 2 + n) % len(APPS)], 'feature')
            self.submit('ky', APPS[0], 'example')
            self.submit('nanoid', APPS[2], 'unused')

    def registry(self, package, repo=None):
        url = 'git+https://github.com/' + (repo or LIBS[package]) + '.git'
        metadata = dict(name=package, repository=dict(url=url), version='1.0.0')
        self.vm.mock_web('^https://registry[.]npmjs[.]org/' + package + '/latest$',
                         {'status': 200, 'body': json.dumps(metadata).encode()})

    def evidence(self, package, app, case, challenge=None):
        if package not in LIBS or app not in APPS or case not in ('feature', 'unused', 'example', 'copy'):
            raise ValueError('Unknown fixture')
        self.vm.clear_mocks()
        binding, usage = SNIPPETS[package]
        label = APPS[0] if case == 'copy' else app
        if case == 'unused':
            usage = 'export const version = 1'
        source = f"// {label}\nimport {binding} from '{package}'\n{usage}"
        verdict = {'example':'example', 'unused':'insufficient'}.get(case, 'integrated')
        manifest = json.dumps({'dependencies': {p: '1.0.0' for p in LIBS}})
        base = re.escape('https://raw.githubusercontent.com/' + app + '/' + PINS[app] + '/')
        def mock(path, body):
            self.vm.mock_web('^' + base + re.escape(path) + '$', {'status': 200, 'body': body.encode()})
        mock('package.json', manifest)
        path = ('examples/' if case == 'example' else 'src/') + package + '.ts'
        mock(path, source)
        if challenge in ('tutorial', 'respond'):
            mock('README.md', 'The ' + path + ' module is used exclusively by our tutorial.')
            verdict = 'example'
        elif challenge == 'runtime':
            mock('README.md', 'The ' + path + ' module is used by the main application.')
        if challenge == 'respond':
            mock('src/main.ts', 'import "./' + package + '"')
            verdict = 'integrated'
        checks = dict(import_verified=True, functional_usage=verdict != 'insufficient',
                      production_context=verdict == 'integrated', example_only=verdict == 'example',
                      evidence_consistent=True)
        self.vm.mock_llm('Review a JavaScript dependency', checks)
        return path

    def submit(self, package, app, case):
        path = self.evidence(package, app, case)
        self.vm.sender = create_address(package)
        result = self.contract.submit(package, app, path, 3)
        self.order.append((package, app))
        return result

    def action(self, data):
        op = data['op']
        if op == 'reset':
            self.reset()
        elif op == 'create':
            self.reset(data['amount'], data['title'], False)
        elif op == 'submit':
            self.submit(data['package'], data['app'], data['case'])
        elif op == 'review':
            state = self.contract.get_round()
            if state['phase'] != 'open':
                raise ValueError('Round is no longer open')
            self.vm.warp(state['close_at'])
        elif op == 'challenge':
            package, app = data['package'], data['app']
            self.evidence(package, app, 'feature', data.get('context', 'tutorial'))
            self.vm.sender = create_address('reviewer')
            self.contract.challenge(package, app, 'README.md')
        elif op == 'response':
            state = self.contract.get_round()
            if state['phase'] != 'review':
                raise ValueError('Start review first')
            self.vm.warp(state['respond_at'])
        elif op == 'respond':
            package, app = data['package'], data['app']
            self.evidence(package, app, 'feature', 'respond')
            self.vm.sender = create_address(package)
            self.contract.respond(package, app, 'src/main.ts')
        elif op == 'finalize':
            state = self.contract.get_round()
            if state['phase'] != 'response':
                raise ValueError('Start the response window first')
            self.vm.warp(state['settle_at'])
            self.contract.finalize()
        elif op == 'acknowledge' and data['actor'] in [*LIBS, 'sponsor']:
            self.vm.sender = create_address(data['actor'])
            self.contract.acknowledge(data['attempt'])
        elif op == 'withdraw' and data['actor'] in [*LIBS, 'sponsor']:
            self.vm.sender = create_address(data['actor'])
            self.contract.withdraw()
        else:
            raise ValueError('Unknown action')

    def state(self):
        s = self.contract.get_round()
        s['claims'].sort(key=lambda c: self.order.index((c['package'], c['app'])))
        for claim in s['claims']:
            claim['history'] = [self.contract.get_revision(claim['package'], claim['app'], i)
                                for i in range(1, claim['revision'] + 1)]
        s.update(title=self.title, transfers={a:str(v) for a,v in self.vm._test_transfers})
        s['pool'] = str(s['pool'])
        for values in (s['allocation']['amounts'], s['owed']):
            for key in values:
                values[key] = str(values[key])
        s['allocation']['refund'] = str(s['allocation']['refund'])
        return s
