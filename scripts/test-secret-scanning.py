#!/usr/bin/env python3
"""Offline synthetic checks for credential patterns and staged-file coverage."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
SCANNER = os.environ.get('GITLEAKS_BIN', 'gitleaks')


class SecretScanningTests(unittest.TestCase):
    def scan(self, content, relative_path='settings.txt'):
        with tempfile.TemporaryDirectory(prefix='crm-scanner-test-') as directory:
            root = Path(directory)
            source = root / 'input'
            source.mkdir()
            target = source / relative_path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content)
            report = root / 'report.json'
            result = subprocess.run(
                [SCANNER, 'dir', str(source), '--config', str(ROOT / '.gitleaks.toml'),
                 '--redact=100', '--no-banner', '--no-color', '--ignore-gitleaks-allow',
                 '--report-format', 'json', '--report-path', str(report)],
                capture_output=True, text=True,
            )
            self.assertIn(result.returncode, (0, 1), 'Scanner failed to run')
            findings = json.loads(report.read_text())
            # Only rule names can appear in assertion output, never fixture values.
            return {item['RuleID'] for item in findings}

    def test_remote_database_uri_with_weak_password(self):
        scheme = 'post' + 'gresql'
        value = f'{scheme}://owner:{"r" * 8}@db.company.invalid:5432/crm'
        self.assertIn('credentialed-database-uri', self.scan(value))

    def test_low_entropy_signing_secret_formats(self):
        key = 'JWT' + '_SECRET'
        weak_value = 'raven-door-7'
        cases = {
            'literal-env-signing-secret': f'{key}={weak_value}\n',
            'literal-code-signing-secret':
                'jwt' + f'Secret: process.env.{key} || "{weak_value}"',
            'literal-render-signing-secret': f'- key: {key}\n  value: {weak_value}\n',
        }
        for rule, content in cases.items():
            with self.subTest(rule=rule):
                self.assertIn(rule, self.scan(content))

    def test_literal_seed_password(self):
        content = 'bcrypt.' + 'hash("' + 'raven-door-7' + '", 12)'
        self.assertIn('literal-bcrypt-password', self.scan(content))

    def test_fixture_exception_only_applies_to_its_test_file(self):
        content = 'process.env.' + ('JWT' + '_SECRET') + " = 'isolated-regression-test-secret';"
        self.assertEqual(self.scan(content, 'backend/tests/issue-regressions.test.ts'), set())
        self.assertIn('literal-code-signing-secret', self.scan(content))

    def test_blank_values_and_exact_local_placeholder_are_safe(self):
        content = (ROOT / 'backend/.env.example').read_text()
        content += '\nJWT' + '_SECRET=\nACCESS_LOCKDOWN=0\n'
        self.assertEqual(self.scan(content), set())

    def test_staged_secret_detected_even_if_working_copy_is_clean(self):
        with tempfile.TemporaryDirectory(prefix='crm-staged-test-') as directory:
            root = Path(directory)
            shutil.copyfile(ROOT / '.gitleaks.toml', root / '.gitleaks.toml')
            subprocess.run(['git', 'init', '-q', str(root)], check=True, capture_output=True)
            fixture = root / 'settings.txt'
            fixture.write_text(('JWT' + '_SECRET=') + 'raven-door-7' + '\n')
            subprocess.run(['git', '-C', str(root), 'add', 'settings.txt'],
                           check=True, capture_output=True)
            fixture.write_text('')
            result = subprocess.run(
                ['sh', str(ROOT / 'scripts/check-secrets.sh'), 'staged'],
                cwd=root, env={**os.environ, 'GITLEAKS_BIN': SCANNER},
                capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 1, 'A secret staged for commit must be blocked')


if __name__ == '__main__':
    unittest.main()
