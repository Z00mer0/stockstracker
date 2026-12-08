"""Odczyt zrzutu: wycofany model obrazowy → następny z listy; JSON z odpowiedzi
z rozumowaniem <think> i płotkami ```."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

class Resp:
    def __init__(self, text):
        self.choices = [type('C', (), {'message': type('M', (), {'content': text})()})()]

calls = []
class Completions:
    def create(self, model, max_tokens, messages):
        calls.append(model)
        if model == 'qwen/qwen3.8-27b':
            raise RuntimeError("Error code: 404 - {'error': {'code': 'model_not_found'}}")
        return Resp('<think>analiza</think>```json\n{"periods": [], "currency": "USD"}\n```')
client = type('Cl', (), {'chat': type('Ch', (), {'completions': Completions()})()})()

text = server._groq_vision(client, [])
check(calls == ['qwen/qwen3.8-27b', 'qwen/qwen3.6-27b'], f'kolejność: {calls}')
check(server._groq_vision_ok['model'] == 'qwen/qwen3.6-27b', 'zapamiętany model')
check(server._json_object_from(text) == {'periods': [], 'currency': 'USD'}, f'json: {text!r}')
calls.clear(); server._groq_vision(client, [])
check(calls == ['qwen/qwen3.6-27b'], f'drugi raz od razu działający: {calls}')
check(server._json_object_from('Oto dane: {"a": 1} — koniec') == {'a': 1}, 'tekst wokół JSON-a')

class Boom:
    def create(self, **kw):
        raise RuntimeError('Error code: 401 - invalid api key')
server._groq_vision_ok['model'] = None
try:
    server._groq_vision(type('Cl', (), {'chat': type('Ch', (), {'completions': Boom()})()})(), [])
    check(False, 'błąd klucza powinien przejść dalej')
except RuntimeError as e:
    check('401' in str(e), 'inny błąd nie przechodzi do następnego modelu')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_groq_vision')
