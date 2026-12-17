"""Windows gltest adapter for the pinned GenVM runner. All external actions are simulated."""
import os


import gltest.direct.loader as _loader


def _windows_safe_inject_message_to_fd0(vm) -> None:
    """Inject the message context into stdin (fd 0) without Windows unlink bug."""
    from genlayer.py import calldata
    from genlayer.py.types import Address

    sender_addr = vm.sender
    if isinstance(sender_addr, bytes):
        sender_addr = Address(sender_addr)

    contract_addr = vm._contract_address
    if isinstance(contract_addr, bytes):
        contract_addr = Address(contract_addr)

    origin_addr = vm.origin
    if isinstance(origin_addr, bytes):
        origin_addr = Address(origin_addr)

    message_data = {
        "contract_address": contract_addr,
        "sender_address": sender_addr,
        "origin_address": origin_addr,
        "stack": [],
        "value": vm._value,
        "datetime": vm._datetime,
        "is_init": False,
        "chain_id": vm._chain_id,
        "entry_kind": 0,
        "entry_data": b"",
        "entry_stage_data": None,
    }

    encoded = calldata.encode(message_data)

    import tempfile
    fd, path = tempfile.mkstemp()
    vm._input_path = path
    try:
        os.write(fd, encoded)
        os.lseek(fd, 0, os.SEEK_SET)

        original_stdin = os.dup(0)
        vm._original_stdin_fd = original_stdin

        os.dup2(fd, 0)
    finally:
        os.close(fd)


if hasattr(_loader, "_inject_message_to_fd0") and _loader._inject_message_to_fd0 is not None:
    _loader._inject_message_to_fd0 = _windows_safe_inject_message_to_fd0


def _allocate_pinned_contract(contract_cls, vm, *args, **kwargs):
    os.dup2(vm._original_stdin_fd, 0)
    os.close(vm._original_stdin_fd)
    vm._original_stdin_fd = None
    os.unlink(vm._input_path)
    # Pinned runners use genlayer.py.storage; newer gltest probes genlayer.storage.
    from genlayer.py.storage import ROOT_SLOT_ID
    from genlayer.py.storage._internal.generate import (
        ORIGINAL_INIT_ATTR, _storage_build,
    )
    td = _storage_build(contract_cls, {})
    instance = td.get(vm._storage.get_store_slot(ROOT_SLOT_ID), 0)
    vm._refresh_gl_message()
    init = getattr(td.cls, '__init__')
    getattr(init, ORIGINAL_INIT_ATTR, init)(instance, *args, **kwargs)
    import sys
    from datetime import datetime
    from types import SimpleNamespace
    from genlayer import gl
    module = sys.modules[contract_cls.__module__]
    class BlockDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromisoformat(vm._datetime.replace('Z', '+00:00')).replace(tzinfo=None)
    module.datetime = BlockDateTime
    vm._test_transfers = []
    module._payout = lambda recipient, amount: vm._test_transfers.append((recipient.lower(), amount)) if amount else None
    def run(leader, validator):
        result = leader()
        if not validator(gl.vm.Return(calldata=result)):
            raise RuntimeError('Local validator disagreed')
        vm._captured_validators.append((leader, validator, result))
        return result
    def web_get(url):
        data = vm._match_web_mock(url, 'GET')
        if data is None:
            raise RuntimeError('Unmocked URL: ' + url)
        data = data.get('response', data)
        return SimpleNamespace(status=data.get('status', 200), body=data.get('body', b''))
    def prompt(text, **kwargs):
        for pattern, response in vm._llm_mocks:
            if pattern.search(text):
                return response
        raise RuntimeError('Unmocked LLM prompt')
    gl.vm.run_nondet_unsafe = run
    gl.nondet.web.get = web_get
    gl.nondet.exec_prompt = prompt
    return instance

_loader._allocate_contract = _allocate_pinned_contract


from gltest.direct.vm import VMContext
_original_refresh = VMContext._refresh_gl_message

def _refresh_pinned_message(self):
    import sys
    if 'genlayer.gl' not in sys.modules:
        return _original_refresh(self)
    from genlayer import gl
    from genlayer.py.types import Address, u256
    def addr(value):
        return Address(value) if isinstance(value, bytes) else value
    gl.message = gl.message._replace(
        sender_address=addr(self.sender), origin_address=addr(self.origin),
        value=u256(self._value), chain_id=u256(self._chain_id))
    gl.message_raw.update(sender_address=addr(self.sender),
        origin_address=addr(self.origin), value=self._value, datetime=self._datetime)

VMContext._refresh_gl_message = _refresh_pinned_message


