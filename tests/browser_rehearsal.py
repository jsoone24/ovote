"""From the repo root after pnpm build, with Python playwright and Chromium."""
from datetime import datetime, timedelta
from pathlib import Path
import os
import re
import shutil
import sys
import uuid
import subprocess
from playwright.sync_api import sync_playwright, expect

url = 'http://127.0.0.1:5173'
output = os.environ.get('REHEARSAL_SHOTS')


def snapshot(page, name):
    if output:
        page.screenshot(path=str(Path(output) / f'{name}.png'), full_page=True)


def run(browser, server):
    def login(name, width=1050):
        page = browser.new_page(viewport={'width':width, 'height':820})
        page.set_default_timeout(20000)
        page.on('dialog', lambda d: d.accept())
        page.goto(url+'/login')
        email = name+'@example.test'
        page.fill('#email', email)
        page.press('#email', 'Enter')
        page.wait_for_selector('#code')
        line = server.stdout.readline().split()
        assert line[:3] == ['Demo', 'OTP', email]
        page.fill('#code', line[3])
        page.press('#code', 'Enter')
        page.wait_for_url('**/agendas')
        return page

    def click(page, text):
        page.get_by_role('button', name=text, exact=True).click()

    admin = login('admin')
    admin.goto(url+'/admin/agendas/new')
    title = 'Library hours ' + uuid.uuid4().hex[:8]
    admin.fill('#title',title)
    admin.fill('#desc','Should we open on Sunday?')
    admin.fill('#openAt',(datetime.now()-timedelta(minutes=3)).strftime('%Y-%m-%dT%H:%M'))
    click(admin, 'generate trustee keys')
    keys = admin.locator('code.mono').all_text_contents()
    assert len(keys) == 3
    admin.check('input[type=checkbox]')
    click(admin, 'create agenda')
    click(admin, 'open agenda detail')
    admin.wait_for_selector('textarea')
    detail = admin.url
    agenda = detail.split('/')[-1]
    admin.set_input_files('input[type=file]', dict(name='voters.csv', mimeType='text/csv',
                         buffer=b'email\nreader@example.test\nreader@example.test'))
    expect(admin.get_by_role('button', name='add 1 voter')).to_be_enabled()
    admin.locator('button',has_text=re.compile('add', re.I)).last.click()
    click(admin, 'open voting')
    admin.wait_for_selector('button.danger')
    print('Agenda open', flush=True)
    voter = login('reader',375)
    election = voter.locator('ul.agenda-list li').filter(has_text=title)
    election.wait_for()
    snapshot(voter, 'agendas')
    election.get_by_role('link',name='Vote',exact=True).click()
    voter.check('input[type=radio][value=yes]')
    click(voter, 'Prepare encrypted ballot')
    click(voter, 'Audit and discard')
    click(voter, 'Prepare encrypted ballot')
    snapshot(voter,'review')
    sent = []

    def drop_reply(route):
        sent.append(route.request.headers)
        result = route.fetch()
        assert result.status == 201
        route.abort()

    voter.route('**/api/ballots',drop_reply)
    click(voter,'Cast ballot')
    voter.get_by_text('Submission unconfirmed').wait_for()
    assert len(sent) == 1 and 'authorization' not in sent[0]
    click(voter,'Check bulletin board')
    voter.get_by_text('Ballot recorded').wait_for()
    code = voter.locator('input[readonly]').input_value()
    voter.goto(url+'/agendas')
    election.locator('summary').click()
    election.locator('details input').fill(code)
    click(election,'Check bulletin board')
    voter.get_by_text(re.compile('This code appears')).wait_for()
    print('Audit, cast, dropped response and board lookup passed',flush=True)
    click(admin,'close voting')
    admin.get_by_role('button',name='publish tally').wait_for()
    for i in (1,2):
        trustee = login(f'trustee{i}')
        admin.goto(url+'/admin/users')
        row = admin.locator('tr',has_text=f'trustee{i}@example.test')
        row.get_by_role('button',name='trustee',exact=True).click()
        expect(row.locator('code')).to_have_text('trustee')
        trustee.goto(url+'/agendas/'+agenda+'/trustee')
        trustee.select_option('#trusteeIndex',str(i))
        trustee.fill('#secret',keys[i-1])
        click(trustee,'compute & submit decryption shares')
        trustee.get_by_text('All 2 options submitted.').wait_for()
    admin.goto(detail)
    click(admin,'publish tally')
    admin.get_by_text('view result',exact=True).wait_for()
    voter.goto(url+'/agendas/'+agenda+'/result')
    expect(voter.locator('tbody tr').first.locator('strong')).to_have_text('1')
    expect(voter.locator('tbody tr').last.locator('strong')).to_have_text('0')
    snapshot(voter,'results')
    print('Two trustees, published tally 1–0 passed')


if __name__ == '__main__':
    server = subprocess.Popen(['node','apps/web/demo.mjs'] + (['--test-fabric'] if '--test-fabric' in sys.argv else []),stdout=subprocess.PIPE,text=True)
    try:
        assert 'Demo ready' in server.stdout.readline()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
            run(browser, server)
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
