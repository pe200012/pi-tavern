#!/usr/bin/env python3
"""Compare captured SillyTavern POST messages with preset2agent output."""

import difflib
import hashlib
import json
from pathlib import Path

root = Path('.audit/st')
st_messages = json.load(open(root / 'st-openai-payload.json'))['messages']
p2a_messages = json.load(open(root / 'preset2agent-native-plan.json'))['messages']


def sig(message):
    content = message.get('content', '')
    return {
        'role': message.get('role'),
        'length': len(content),
        'sha256': hashlib.sha256(content.encode()).hexdigest()[:16],
        'start': content[:80],
    }


def role_content_equal(left, right):
    return (
        bool(left)
        and bool(right)
        and left.get('role') == right.get('role')
        and left.get('content') == right.get('content')
    )


def compare_seq(left_messages, right_messages):
    rows = []
    for index in range(max(len(left_messages), len(right_messages))):
        left = left_messages[index] if index < len(left_messages) else None
        right = right_messages[index] if index < len(right_messages) else None
        rows.append({
            'index': index,
            'st': sig(left) if left else None,
            'preset2agent': sig(right) if right else None,
            'roleEqual': bool(left and right and left.get('role') == right.get('role')),
            'contentEqual': bool(left and right and left.get('content') == right.get('content')),
            'roleContentEqual': role_content_equal(left, right),
        })
    return rows


def first_diff(left, right, limit=3000):
    if left == right:
        return ''
    return '\n'.join(difflib.unified_diff(
        left.splitlines(),
        right.splitlines(),
        fromfile='st',
        tofile='preset2agent',
        lineterm='',
    ))[:limit]


rows = compare_seq(st_messages, p2a_messages)
exact = sum(1 for row in rows if row['roleContentEqual'])
mismatches = [row for row in rows if not row['roleContentEqual']]

diagnostics = {
    'counts': {
        'st': len(st_messages),
        'preset2agentNative': len(p2a_messages),
    },
    'exactRoleContentByIndex': exact,
    'allRoleContentEqual': exact == len(st_messages) == len(p2a_messages),
    'rowsNative': rows,
    'mismatches': mismatches,
    'firstNativeMismatchDiff': '',
    'firstRuntimeMismatchDiff': '',
}

if mismatches:
    index = mismatches[0]['index']
    if index < len(st_messages) and index < len(p2a_messages):
        diagnostics['firstNativeMismatchDiff'] = first_diff(
            st_messages[index].get('content', ''),
            p2a_messages[index].get('content', ''),
        )

# ── runtime comparison ────────────────────────────────────────

runtime_result = json.load(open(root / 'preset2agent-runtime-result.json'))
runtime_messages = runtime_result['providerRequest']['messages']
runtime_rows = compare_seq(st_messages, runtime_messages)
runtime_exact = sum(1 for row in runtime_rows if row['roleContentEqual'])
runtime_mismatches = [row for row in runtime_rows if not row['roleContentEqual']]

diagnostics['counts']['preset2agentRuntime'] = len(runtime_messages)
diagnostics['exactRuntimeRoleContentByIndex'] = runtime_exact
diagnostics['allRuntimeRoleContentEqual'] = (
    runtime_exact == len(st_messages) == len(runtime_messages)
)
diagnostics['rowsRuntime'] = runtime_rows
diagnostics['runtimeMismatches'] = runtime_mismatches

if runtime_mismatches:
    index = runtime_mismatches[0]['index']
    if index < len(st_messages) and index < len(runtime_messages):
        diagnostics['firstRuntimeMismatchDiff'] = first_diff(
            st_messages[index].get('content', ''),
            runtime_messages[index].get('content', ''),
        )

json.dump(
    diagnostics,
    open(root / 'comparison-diagnostics.json', 'w'),
    ensure_ascii=False,
    indent=2,
)

print(json.dumps(diagnostics['counts'], ensure_ascii=False, indent=2))
print('exactRoleContentByIndex', f'{exact}/{len(st_messages)}')
print('allRoleContentEqual', diagnostics['allRoleContentEqual'])
print('exactRuntimeRoleContentByIndex', f'{runtime_exact}/{len(st_messages)}')
print('allRuntimeRoleContentEqual', diagnostics['allRuntimeRoleContentEqual'])
if mismatches:
    print('\nMismatches:')
    for row in mismatches:
        print(
            row['index'],
            'roleEq', row['roleEqual'],
            'contentEq', row['contentEqual'],
            'ST', row['st'],
            'P2A', row['preset2agent'],
        )
    print('\nFirst native diff preview:\n', diagnostics['firstNativeMismatchDiff'])
if runtime_mismatches:
    print('\nRuntime Mismatches:')
    for row in runtime_mismatches:
        print(
            row['index'],
            'roleEq', row['roleEqual'],
            'contentEq', row['contentEqual'],
            'ST', row['st'],
            'P2A', row['preset2agent'],
        )
    print('\nFirst runtime diff preview:\n', diagnostics['firstRuntimeMismatchDiff'])
