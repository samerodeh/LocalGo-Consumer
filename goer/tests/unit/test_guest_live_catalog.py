from goer_localgo.api import main as api
from goer_localgo.domain.catalog import get_catalog_repository, JsonCatalogRepository
from goer_localgo.integrations.localgo.catalog_repository import LocalGoCatalogRepository


def test_guest_uses_published_backend_catalog_when_configured(monkeypatch):
    monkeypatch.setenv('LOCALGO_API_URL', 'http://127.0.0.1:19009')
    seen = []

    def turn(*args):
        seen.append(get_catalog_repository())
        return 'stub response'

    monkeypatch.setattr(api, 'run_conversation_turn', turn)
    assert api._run_guest_turn('pizza', None, 'demo-user') == 'stub response'
    assert isinstance(seen[0], LocalGoCatalogRepository)
    assert seen[0].base_url == 'http://127.0.0.1:19009'


def test_guest_without_backend_uses_explicit_sample_catalog(monkeypatch):
    monkeypatch.delenv('LOCALGO_API_URL', raising=False)
    seen = []
    monkeypatch.setattr(api, 'run_conversation_turn', lambda *args: seen.append(get_catalog_repository()))
    api._run_guest_turn('pizza', None, 'demo-user')
    assert isinstance(seen[0], JsonCatalogRepository)
