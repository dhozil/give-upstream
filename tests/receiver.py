# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
from genlayer import *


class StudioReceiver(gl.Contract):
    target: Address
    owner: Address
    accepting: bool
    deliveries: u256
    payment: str

    def __init__(self, target: str) -> None:
        self.target = Address(target)
        self.owner = gl.message.sender_address
        self.accepting = False
        self.deliveries = u256(0)
        self.payment = ''

    def _check(self) -> None:
        if gl.message.sender_address != self.owner:
            raise gl.vm.UserError('Test owner only')

    @gl.public.write.payable
    def start(self) -> None:
        self._check()
        gl.get_contract_at(self.target).emit(value=gl.message.value, on='finalized').open_round(
            {'is-unicode-supported': 'sindresorhus/is-unicode-supported'},
            {'sindresorhus/log-symbols': 'aab590f8cb4b895b39f3d6d97d458daa6a8fc9ae'},
            0, 0, [], 'Payment recovery test')

    @gl.public.write
    def authorize(self, operator: str, round_id: int) -> None:
        self._check()
        gl.get_contract_at(self.target).emit(on='finalized').set_relayer(operator, round_id, True)

    @gl.public.write
    def allow_retry(self) -> None:
        self._check()
        self.accepting = True

    @gl.public.write.payable
    def receive_upstream(self, payment_id: str) -> None:
        if gl.message.sender_address != self.target or not self.accepting:
            raise gl.vm.UserError('Test receiver declined transfer')
        self.payment = payment_id
        self.deliveries = u256(int(self.deliveries) + 1)

    @gl.public.view
    def status(self) -> dict:
        return dict(balance=str(self.balance), deliveries=int(self.deliveries), payment=self.payment)

