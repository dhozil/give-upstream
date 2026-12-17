import pytest
from fixtures_vm import APPS, LIBS, PINS, Round, UNIT, address, create_address


@pytest.fixture(scope='module')
def sandbox():
    demo = Round()
    yield demo
    demo.context.close()


@pytest.fixture
def d(sandbox):
    sandbox.reset(1000, 'Test round', False)
    return sandbox


def reject(reason):
    from genlayer import gl
    return pytest.raises(gl.vm.UserError, match=reason)


def test_sponsor_and_allowlist(d):
    vm, contract = d.vm, d.contract
    vm.revert(d.start)
    vm.value = UNIT
    vm.sender = create_address('sponsor')
    with reject('Repeated commit'):
        contract.open_round(LIBS, dict(PINS, **{'fork/copy': PINS[APPS[0]]}), 24, 24)
    with reject('Invalid application'):
        contract.open_round(LIBS, {'org/app':'main'}, 24, 24)
    with reject('Invalid duration'):
        contract.open_round(LIBS, PINS, 0, 100)
    vm.value = 0
    with reject('Fund the pool'):
        contract.open_round(LIBS, PINS, 1, 1)
    with reject('Unknown round'):
        contract.get_round()


def test_marker_bound_to_wallet(d):
    d.vm.revert(d.start)
    d.vm.value = 123
    d.contract.open_round(LIBS, PINS, 1, 1)
    d.vm.value = 0
    d.vm.clear_mocks()
    d.registry('zod')
    d.vm.mock_web('colinhacks/zod/main/', {'status':200, 'body':('give-upstream zod '+address('zod')).encode()})
    with reject('marker'):
        d.contract.register('zod')
    d.vm.sender = create_address('zod')
    d.contract.register('zod')
    assert d.contract.get_round()['payees']['zod'] == address('zod')
    with reject('registered package'):
        d.contract.register('zod')


def test_preconditions(d):
    with reject('Maintainer'):
        d.contract.submit('zod', APPS[0], 'a.js', 1)
    d.vm.sender = create_address('zod')
    with reject('Ineligible'):
        d.contract.submit('zod', 'random/fork', 'src/a.js', 1)
    for path in ('../a.js', 'a?x=3.ts', 'a#x.ts', '/a.js', 'http://x/hi.ts', 'a.md'):
        with reject('Invalid source'):
            d.contract.submit('zod', APPS[0], path, 1)
    path = d.evidence('zod', APPS[0], 'feature')
    with reject('Invalid citation'):
        d.contract.submit('zod', APPS[0], path, 100)
    assert not d.state()['claims']


def test_fetch_failure_is_retryable(d):
    d.vm.sender = create_address('zod')
    d.vm.clear_mocks()
    d.vm.mock_web('package.json', {'status':503, 'body':b'Unavailable'})
    with reject('File unavailable'):
        d.contract.submit('zod', APPS[0], 'a.js', 1)
    assert d.submit('zod', APPS[0], 'feature')['verdict'] == 'integrated'


def test_manifest_is_required(d):
    d.vm.sender = create_address('zod')
    d.vm.clear_mocks()
    d.vm.mock_web('package.json', {'status':200,'body':b'{"devDependencies":{"zod":"1"}}'})
    d.vm.mock_web('a.js', {'status':200,'body':b'const v = 42'})
    with reject('Missing runtime dependency'):
        d.contract.submit('zod', APPS[0], 'a.js', 1)


def test_validator_compares_result_and_evidence(d):
    from genlayer import gl
    d.submit('zod', APPS[0], 'feature')
    _, validate, result = d.vm._captured_validators[-1]
    assert validate(gl.vm.Return(calldata=result))
    for field in ('source_hash','manifest_hash','verdict','quote'):
        assert not validate(gl.vm.Return(calldata=dict(result, **{field:'changed'})))
    d.evidence('zod', APPS[0], 'unused')
    assert not validate(gl.vm.Return(calldata=result))


def test_duplicate_adoption(d):
    d.submit('zod', APPS[0], 'feature')
    with reject('Duplicate pair'):
        d.submit('zod', APPS[0], 'example')
    with reject('Duplicate implementation'):
        d.submit('zod', APPS[1], 'copy')
    assert len(d.state()['claims']) == 1


def test_review_window(d):
    d.submit('nanoid', APPS[2], 'feature')
    challenge = dict(op='challenge', package='nanoid', app=APPS[2])
    with reject('Outside review'):
        d.action(challenge)
    d.action(dict(op='review'))
    with reject('Submissions closed'):
        d.submit('ky', APPS[1], 'feature')
    with reject('not ready'):
        d.contract.finalize()
    d.action(challenge)
    claim = d.state()['claims'][0]
    assert claim['initial'] == 'integrated' and claim['verdict'] == 'example'
    assert claim['challenger'] == address('reviewer')
    with reject('Invalid challenge'):
        d.action(challenge)
    d.action(dict(op='response'))
    d.action(dict(op='finalize'))
    with reject('Outside review'):
        d.action(challenge)
    assert int(d.state()['owed'][address('sponsor')]) == 1000 * UNIT


def test_no_qualifying_claims(d):
    d.submit('ky', APPS[0], 'unused')
    d.submit('ky', APPS[1], 'example')
    d.action(dict(op='review'))
    d.action(dict(op='response'))
    d.action(dict(op='finalize'))
    d.action(dict(op='withdraw', actor='sponsor'))
    assert d.vm._test_transfers == [(address('sponsor'), 1000 * UNIT)]


def test_conservation_and_single_withdrawal(d):
    for package, app in [('zod',APPS[0]),('zod',APPS[1]),('ky',APPS[1])]:
        d.submit(package, app, 'feature')
    with reject('No amount due'):
        d.contract.withdraw()
    d.action(dict(op='review'))
    d.action(dict(op='response'))
    d.action(dict(op='finalize'))
    s = d.contract.get_round()
    assert s['owed'][address('sponsor')] == 1
    assert s['owed'][address('zod')] == 2000 * UNIT // 3
    assert sum(s['owed'].values()) == s['pool']
    with reject('not ready'):
        d.contract.finalize()
    for actor in ('zod', 'sponsor', 'ky'):
        d.action(dict(op='withdraw',actor=actor))
        with reject('No amount due'):
            d.contract.withdraw()
    assert sum(v for _,v in d.vm._test_transfers) == s['pool']
    assert not any(d.contract.get_round()['owed'].values())


def test_round_reset(d):
    d.reset()
    assert len(d.state()['claims']) == 14
    assert d.state()['allocation']['points'] == {'zod':5,'date-fns':3,'nanoid':2,'ky':2}
    d.reset(10, 'Empty', False)
    assert d.state()['claims'] == []
    assert d.state()['transfers'] == {}


def test_unsuccessful_challenge_preserves_evidence_and_review_rights(d):
    d.submit('zod', APPS[0], 'feature')
    d.action(dict(op='review'))
    before = d.state()['claims']
    challenge = dict(op='challenge', package='zod', app=APPS[0])
    d.action(dict(challenge, context='runtime'))
    after = d.state()['claims'][0]
    assert after['verdict'] == before[0]['verdict'] and after['revision'] == 2
    assert after['history'][0] == before[0]['history'][0]
    d.action(dict(challenge, context='tutorial'))
    assert d.state()['allocation']['points']['zod'] == 0


def test_registry_mismatch_does_not_install_payee(d):
    d.vm.revert(d.start)
    d.vm.value = 10
    d.contract.open_round(LIBS, PINS, 1, 1)
    d.vm.value = 0
    d.vm.sender = create_address('zod')
    d.vm.clear_mocks()
    d.registry('zod', 'wrong/zod')
    with reject('Registry repository'):
        d.contract.register('zod')
    assert d.contract.get_round()['identities'] == {}


def test_exact_criteria_and_url_binding(d):
    from genlayer import gl
    claim = d.submit('zod', APPS[0], 'feature')
    _, validate, result = d.vm._captured_validators[-1]
    for field, value in claim['checks'].items():
        changes = dict(result['checks'], **{field: not value})
        assert not validate(gl.vm.Return(calldata=dict(result, checks=changes)))
    for field in ('source_url', 'manifest_url', 'commit', 'path', 'app', 'package', 'points'):
        assert not validate(gl.vm.Return(calldata=dict(result, **{field: 'changed'})))
    assert claim['commit'] in claim['source_url']
    assert d.state()['identities']['zod']['wallet'] == address('zod')


def test_preview_no_credit_and_malformed_review(d):
    path = d.evidence('ky', APPS[1], 'feature')
    assert d.contract.preview_claim('ky', APPS[1], path, 3)['points'] == 1
    assert not d.state()['claims']
    d.vm._llm_mocks.clear()
    d.vm.mock_llm('Review', {'import_verified': 'true'})
    with reject('Invalid review fields'):
        d.contract.preview_claim('ky', APPS[1], path, 3)


def test_pinned_lockfile(d):
    import json
    d.vm.revert(d.start)
    d.vm.value = 100
    d.contract.open_round(LIBS, PINS, 1, 1, [APPS[0]])
    d.vm.value = 0
    for spec in ('2.0.0', '1.0.0'):
        path = d.evidence('ky', APPS[0], 'feature')
        entries = {'': {'dependencies': {'ky': spec}}, 'node_modules/ky':
                   {'version':'1.0.0', 'resolved':'https://registry.npmjs.org/ky/-/ky-1.0.0.tgz'}}
        d.vm.mock_web('package-lock.json', {'status':200, 'body':json.dumps({'packages':entries}).encode()})
        if spec == '2.0.0':
            with reject('Lockfile mismatch'):
                d.contract.preview_claim('ky', APPS[0], path, 3)
        else:
            assert d.contract.preview_claim('ky', APPS[0], path, 3)['lock_hash']


def test_response_bound_to_maintainer_and_full_window(d):
    app = APPS[0]
    d.submit('zod', app, 'feature')
    d.action(dict(op='review'))
    d.action(dict(op='challenge', package='zod', app=app))
    with reject('Outside response'):
        d.contract.respond('zod', app, 'src/main.ts')
    d.action(dict(op='response'))
    with reject('Maintainer only'):
        d.contract.respond('zod', app, 'src/main.ts')
    d.action(dict(op='respond', package='zod', app=app))
    claim = d.state()['claims'][0]
    assert [h['evidence']['verdict'] for h in claim['history']] == ['integrated','example','integrated']
    assert claim['history'][1]['evidence']['contexts'][0] == claim['contexts'][0]
    with reject('Invalid response'):
        d.contract.respond('zod', app, 'src/main.ts')
    with reject('not ready'):
        d.contract.finalize()
    d.vm.warp(d.state()['settle_at'])
    with reject('Outside response'):
        d.contract.respond('zod', app, 'src/main.ts')
    assert d.contract.finalize()['points']['zod'] == 1


def test_unavailable_response_expires_without_locking(d):
    d.submit('ky', APPS[0], 'feature')
    d.action(dict(op='review'))
    d.action(dict(op='challenge', package='ky', app=APPS[0]))
    d.action(dict(op='response'))
    d.vm.sender = create_address('ky')
    d.vm.clear_mocks()
    d.vm.mock_web('package.json', {'status':503})
    with reject('File unavailable'):
        d.contract.respond('ky', APPS[0], 'src/main.ts')
    d.action(dict(op='finalize'))
    assert int(d.state()['owed'][address('sponsor')]) == 1000 * UNIT


def test_wallet_acknowledgement_cannot_unlock_retry(d,monkeypatch):
    monkeypatch.setattr(d.vm,'_chain_id',61999)
    for step in ('review','response','finalize'):
        d.action(dict(op=step))
    d.vm.sender = create_address('sponsor')
    c = d.contract
    assert c.withdraw() == 1
    wallet = address('sponsor')
    assert d.state()['payments'][wallet]['payment_id'] == '1:' + wallet + ':1'
    with reject('No pending contract transfer'):
        c.reconcile(wallet, '0x'+'1'*64)
    c.acknowledge(1)
    with reject('No matching attempt'):
        c.acknowledge(1)
    with reject('No amount due'):
        c.withdraw()
    with reject('No pending contract transfer'):
        c.reconcile(wallet, '0x'+'1'*64)


def test_relayer_can_only_send_to_authorizing_recipient_once(d):
    d.submit('zod', APPS[0], 'feature')
    for step in ('review','response','finalize'):
        d.action(dict(op=step))
    wallet = address('zod')
    d.vm.sender = create_address('zod')
    d.contract.set_relayer(address('reviewer'))
    d.vm.sender = create_address('other')
    with reject('Relayer only'):
        d.contract.withdraw_for(wallet)
    d.vm.sender = create_address('reviewer')
    with reject('Relayer only'):
        d.contract.withdraw_for(address('reviewer'))
    d.contract.withdraw_for(wallet)
    assert d.vm._test_transfers == [(wallet, 1000 * UNIT)]
    with reject('No amount due'):
        d.contract.withdraw_for(wallet)
    with reject('No matching attempt'):
        d.contract.acknowledge(1)


def test_round_ids_isolate_sponsors_and_claims(d):
    c, vm = d.contract, d.vm
    d.submit('ky', APPS[0], 'feature')
    vm.sender = create_address('other')
    vm.value = 55
    assert c.open_round(LIBS, PINS, 1, 1, [], 'Other pool') == 2
    vm.value = 0
    assert c.get_round(2)['sponsor'] == address('other')
    assert not c.get_round(2)['claims'] and not c.get_round(2)['payees']
    assert len(c.get_round(1)['claims']) == 1
    with reject('Unknown round'):
        c.finalize(3)
    with reject('Ineligible'):
        c.submit('ky', APPS[0], 'src/ky.ts', 3, 2)
    vm.warp(c.get_round(2)['settle_at'])
    c.finalize(2)
    with reject('not ready'):
        c.finalize(1)
    with reject('No amount due'):
        c.withdraw(1)
    c.withdraw(2)
    assert int(c.list_rounds()['accounted']) == 1000 * UNIT
    assert c.get_round(1)['payments'] == {}
    assert c.get_round(2)['payments'][address('other')]['route'] == 'wallet'


def test_round_paging_and_matching_amounts(d):
    vm, c = d.vm, d.contract
    vm.sender = create_address('sponsor')
    vm.value = 40
    for i in range(2, 13):
        assert c.open_round(LIBS, PINS, 1, 1) == i
    vm.value = 0
    assert [r['id'] for r in c.list_rounds()['items']] == list(range(12, 2, -1))
    assert [r['id'] for r in c.list_rounds(c.list_rounds()['next'])['items']] == [2, 1]
    vm.warp(c.get_round(2)['settle_at'])
    for i in (2, 3):
        c.finalize(i)
        c.withdraw(i)
    assert c.get_round(2)['payments'][address('sponsor')]['payment_id'] != c.get_round(3)['payments'][address('sponsor')]['payment_id']
    assert int(c.list_rounds()['accounted']) == 1000 * UNIT + 9*40


@pytest.fixture
def receiver(d, monkeypatch):
    from genlayer import gl
    import base64, json
    from types import SimpleNamespace
    vm, c = d.vm, d.contract
    vm.sender = create_address('sponsor')
    with reject('Studio only'):
        c.set_relayer(address('reviewer'), 1, True)
    vm._chain_id = 61999
    vm.origin = create_address('controller')
    vm.sender = create_address('sponsor')
    calls = []
    def emit(*, value, on):
        assert on == 'finalized'
        return SimpleNamespace(receive_upstream=lambda key: calls.append((key, int(value))))
    monkeypatch.setattr(gl, 'get_contract_at', lambda addr: SimpleNamespace(emit=emit))
    wallet = address('sponsor')
    for i in (2,3):
        vm.value = 40
        assert c.open_round(LIBS, PINS, 1, 1) == i
        vm.value = 0
        c.set_relayer(address('reviewer'), i, True)
    vm.warp(c.get_round(3)['settle_at'])
    vm.sender = create_address('reviewer')
    for i in (2,3):
        c.finalize(i)
        c.withdraw_for(wallet,i)
    def make(i, status='ERROR'):
        key, amount = calls[i]
        payload = gl.calldata.encode({'':'receive_upstream','args':[key]})
        return dict(hash='0x'+str(i+1)*64, status='FINALIZED', triggered_by='0x'+'a'*64,
            triggered_on='finalized', value=amount, from_address=gl.message.contract_address.as_hex,
            to_address=wallet, data=dict(calldata=base64.b64encode(payload).decode(),
            fee_accounting=dict(source='internal_message')),
            consensus_data=dict(leader_receipt=[dict(mode=role,execution_result=status,
                calldata=base64.b64encode(payload).decode()) for role in ('leader','validator')]))
    rows = [make(0),make(1)]
    def post(url, *, body, headers):
        assert url == 'https://studio.genlayer.com/api'
        req = json.loads(body)
        assert req['method'] == 'eth_getTransactionByHash'
        tx = rows[int(req['params'][0][2])-1]
        return SimpleNamespace(status=200, body=json.dumps(dict(id=1,result=tx)).encode())
    monkeypatch.setattr(gl.nondet.web, 'post', post)
    def fund(extra):
        vm.deal(gl.message.contract_address, 1000*UNIT + extra)
    fund(0)
    yield c, wallet, rows, make, fund
    vm._chain_id = 1
    vm.origin = create_address('sponsor')


def test_return_requires_final_child_and_free_balance(receiver,d):
    c, wallet, rows, make, fund = receiver
    failed = rows[0]['hash']
    with reject('Returned funds unavailable'):
        c.reconcile(wallet, failed, 2)
    fund(40)
    with reject('Different payment'):
        c.reconcile(wallet, failed, 3)
    d.vm.sender = create_address('sponsor')
    with reject('Verify child receipt'):
        c.acknowledge(1,2)
    proof = c.reconcile(wallet, failed, 2)
    assert c.get_payment_receipt(proof['payment_id']) == proof
    assert c.get_round(3)['owed'][wallet] == 0
    assert c.get_round(2)['owed'][wallet] == 40
    with reject('No pending contract transfer'):
        c.reconcile(wallet, failed, 2)
    with reject('Returned funds unavailable'):
        c.reconcile(wallet, rows[1]['hash'], 3)
    assert c.withdraw(2) == 2
    fund(0)
    rows.append(make(2, 'SUCCESS'))
    with reject('Different payment'):
        c.reconcile(wallet, failed, 2)
    c.reconcile(wallet, rows[2]['hash'],2)
    assert c.get_round(2)['payments'][wallet]['status'] == 'delivered'
    assert c.get_payment_receipt(proof['payment_id']) == proof
    with reject('No amount due'):
        c.withdraw(2)
    assert int(c.list_rounds()['accounted']) == 1000 * UNIT


@pytest.mark.parametrize('field,value', [('status','ACCEPTED'), ('triggered_on','accepted'), ('triggered_by',None),
    ('value',41), ('from_address',address('other')), ('to_address',address('other')), ('hash','0x'+'4'*64)])
def test_reject_unrelated_or_nonfinal_receipt(receiver,field,value):
    c,wallet,rows,make,fund = receiver
    fund(40)
    tx = rows[0]['hash']
    rows[0][field] = value
    with reject('Child not final|Different payment'):
        c.reconcile(wallet,tx,2)
    assert c.get_round(2)['owed'][wallet] == 0
    assert c.get_round(2)['payments'][wallet]['status'] == 'pending'


def test_conflicting_receipt_cannot_release_funds(receiver):
    c, wallet, rows, make, fund = receiver
    fund(40)
    rows[0]['consensus_data']['leader_receipt'][1]['execution_result'] = 'SUCCESS'
    with reject('Conflicting receipt'):
        c.reconcile(wallet,rows[0]['hash'],2)
    assert c.get_round(2)['owed'][wallet] == 0


def test_validators_bind_every_payment_field(receiver, d):
    from genlayer import gl
    c, wallet, rows, _, fund = receiver
    fund(40)
    proof = c.reconcile(wallet, rows[0]['hash'], 2)
    _, validate, result = d.vm._captured_validators[-1]
    assert result == proof
    assert validate(gl.vm.Return(calldata=proof))
    for field in proof:
        changed = 'SUCCESS' if field == 'outcome' else 'different'
        assert not validate(gl.vm.Return(calldata=dict(proof, **{field: changed})))
