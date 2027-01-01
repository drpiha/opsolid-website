"""Synthetic cutover contracts; no production, Docker daemon or HTTP calls."""
import contextlib
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("cutover", Path(__file__).parents[1] / "ops" / "opsolid-app-cutover.py")
cutover = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cutover)
OLD = "sha256:"+"a"*64
NEW = "sha256:"+"b"*64
COMMIT = "c"*40
ROLE = "opsolid_runtime_cutover"
STATE = Path("/var/backups/opsolid/app-cutover-"+"d"*24)


def app():
    return {"Id": "e"*64, "Name": "/opsolid-app", "Image": OLD,
            "Config": {"Image": "legacy-tag", "Hostname": "e"*12, "Env": ["DATABASE_URL=postgresql://owner:synthetic@opsolid-db:5432/opsolid?schema=public", "JWT_SECRET="+"x"*48, "GIT_COMMIT=old", "LITERAL=$nonsecret"],
                       "Cmd": ["node", "server.js"], "Entrypoint": ["docker-entrypoint.sh"], "User": "nextjs", "WorkingDir": "/app", "Healthcheck": {"Test": ["CMD", "node", "health"]},
                       "Labels": {"com.docker.compose.project": "opsolid-website", "com.docker.compose.service": "opsolid", "com.docker.compose.config-hash": "old", "traefik.enable": "true"}},
            "HostConfig": {"NetworkMode": "opsolid-website_internal", "Privileged": False, "Binds": ["/var/www/opsolid/uploads:/app/public/uploads:rw"], "RestartPolicy": {"Name": "unless-stopped"}},
            "Mounts": [{"Type": "bind", "Name": None, "Source": "/var/www/opsolid/uploads", "Destination": "/app/public/uploads", "RW": True}],
            "NetworkSettings": {"Networks": {"opsolid-website_internal": {"NetworkID": "internal", "Aliases": ["opsolid-app", "opsolid", "e"*12], "DNSNames": ["opsolid-app", "e"*12], "IPAddress": "192.0.2.1", "EndpointID": "old"}}},
            "State": {"Running": True, "Health": {"Status": "healthy"}, "StartedAt": "old"}}


def config():
    return {"name": "opsolid-website", "services": {"opsolid": {"build": {"context": "/opt/opsolid-website"}, "container_name": "opsolid-app", "entrypoint": [], "command": ["unreviewed-on-disk-command"], "environment": {"LITERAL": "$$nonsecret"}, "healthcheck": {"test": ["CMD", "node", "health"]}, "labels": {"traefik.enable": "true"}}, "opsolid-db": {"image": "postgres:16-alpine", "environment": {"POSTGRES_PASSWORD": "synthetic"}}}, "networks": {}, "volumes": {}}


class PacketContracts(unittest.TestCase):
    def test_app_absence_requires_successful_exact_name_lookup(self):
        with patch.object(cutover, "run", return_value=b"") as query, patch.object(cutover.backup, "inspect") as inspect:
            self.assertIsNone(cutover.current_app())
            self.assertIn("name=^/opsolid-app$", query.call_args.args[0])
            inspect.assert_not_called()
        with patch.object(cutover, "run", side_effect=cutover.backup.ProofError("cutover_command_failed")):
            with self.assertRaises(cutover.backup.ProofError):
                cutover.current_app()
        with patch.object(cutover, "run", return_value=b"invalid\n"):
            with self.assertRaises(cutover.backup.ProofError):
                cutover.current_app()
        current = app()
        with patch.object(cutover, "run", return_value=(current["Id"]+"\n").encode()), patch.object(cutover.backup, "inspect", return_value=current) as inspect:
            self.assertEqual(cutover.current_app(), current)
            inspect.assert_called_once_with(current["Id"])

    def test_complete_healthcheck_is_preserved_or_rejected_before_packet(self):
        current, source = app(), config()
        current["Config"]["Healthcheck"].update(Interval=30_000_000_000, Timeout=10_000_000_000, Retries=5, StartPeriod=60_000_000_000, StartInterval=1_000_000_000)
        source["services"]["opsolid"]["healthcheck"].update(interval="30s", timeout="10s", retries=5, start_period="1m0s", start_interval="1s")
        base, _, _ = cutover.make_packet(source, current, {"role": ROLE, "password": "y"*48}, NEW, COMMIT)
        self.assertEqual(base["services"]["opsolid"]["healthcheck"], source["services"]["opsolid"]["healthcheck"])
        for field, bad in (("interval", "20s"), ("timeout", "1s"), ("retries", 1), ("start_period", "0s"), ("start_interval", "2s"), ("disable", True)):
            changed = copy.deepcopy(source)
            changed["services"]["opsolid"]["healthcheck"][field] = bad
            with self.subTest(field=field), self.assertRaises(cutover.backup.ProofError):
                cutover.make_packet(changed, current, {"role": ROLE, "password": "y"*48}, NEW, COMMIT)

    def test_all_explicit_labels_override_candidate_image_labels(self):
        before, after = app(), app()
        before["Config"]["Labels"]["custom.owner"] = "compose"
        before["Config"]["Labels"]["old.image.only"] = "old"
        after["Image"] = NEW
        after["Config"]["Labels"]["custom.owner"] = "compose"
        after["Config"]["Labels"]["new.image.only"] = "new"
        cutover.verify_app(before, after, NEW, cutover.candidate.environment_map(after["Config"]["Env"]),
                           {"custom.owner": "image", "new.image.only": "new"}, {"custom.owner": "compose", "traefik.enable": "true"})

    def test_packet_preserves_live_startup_and_all_but_three_runtime_fields(self):
        base, forward, rollback = cutover.make_packet(config(), app(), {"role": ROLE, "password": "y"*48}, NEW, COMMIT)
        service = base["services"]["opsolid"]
        self.assertEqual(service["command"], ["node", "server.js"])
        self.assertEqual(service["entrypoint"], ["docker-entrypoint.sh"])
        self.assertEqual(service["environment"]["LITERAL"], "$$nonsecret")
        self.assertNotIn("build", service)
        self.assertEqual(base["services"]["opsolid-db"], config()["services"]["opsolid-db"])
        self.assertEqual(set(forward["services"]), {"opsolid"})
        changed = forward["services"]["opsolid"]
        self.assertEqual(set(changed), {"image", "environment"})
        self.assertEqual(set(changed["environment"]), {"DATABASE_URL", "GIT_COMMIT"})
        self.assertIn("@opsolid-db:5432/opsolid?schema=public", changed["environment"]["DATABASE_URL"])
        self.assertEqual(rollback["services"]["opsolid"]["image"], OLD)

    def test_short_jwt_or_unexpected_database_destination_fails_before_packet(self):
        for env in (["JWT_SECRET=short", "DATABASE_URL=postgresql://owner:pw@opsolid-db:5432/opsolid"], ["JWT_SECRET="+"x"*48, "DATABASE_URL=postgresql://owner:pw@elsewhere:5432/opsolid"]):
            current = app(); current["Config"]["Env"] = env
            with self.assertRaises(Exception):
                cutover.make_packet(config(), current, {"role": ROLE, "password": "y"*48}, NEW, COMMIT)

    def test_up_command_only_targets_app_and_never_builds_pulls_or_dependencies(self):
        command = cutover.compose_command(STATE, "forward", "up")
        self.assertEqual(command[-1], "opsolid")
        for required in ("--no-deps", "--no-build", "--pull", "never", "--wait"):
            self.assertIn(required, command)
        for forbidden in ("down", "build", "pull", "--remove-orphans", "-v"):
            self.assertNotIn(forbidden, command)
        self.assertIn(str(STATE/"base.json"), command)
        self.assertIn(str(STATE/"forward.json"), command)

    def test_runtime_comparison_ignores_only_new_identity_and_network_addresses(self):
        before = app(); after = copy.deepcopy(before)
        after.update(Id="f"*64, Image=NEW)
        after["Config"].update(Image=NEW, Hostname="f"*12)
        after["Config"]["Labels"]["com.docker.compose.config-hash"] = "new"
        after["Config"]["Labels"]["org.opencontainers.image.revision"] = COMMIT
        after["Config"]["Env"] = [item.replace("GIT_COMMIT=old", "GIT_COMMIT="+COMMIT) for item in before["Config"]["Env"]]
        network = after["NetworkSettings"]["Networks"]["opsolid-website_internal"]
        network.update(IPAddress="192.0.2.2", EndpointID="new", Aliases=["opsolid-app", "opsolid", "f"*12], DNSNames=["opsolid-app", "f"*12])
        env = dict(item.split("=",1) for item in after["Config"]["Env"])
        cutover.verify_app(before, after, NEW, env, {"org.opencontainers.image.revision": COMMIT}, {"traefik.enable": "true"})
        for field in ("Cmd", "User", "WorkingDir", "Healthcheck"):
            drift = copy.deepcopy(after); drift["Config"][field] = "unexpected"
            with self.subTest(field=field), self.assertRaises(Exception):
                cutover.verify_app(before, drift, NEW, env, {"org.opencontainers.image.revision": COMMIT}, {"traefik.enable": "true"})
        drift = copy.deepcopy(after); drift["HostConfig"]["Privileged"] = True
        with self.assertRaises(Exception):
            cutover.verify_app(before, drift, NEW, env, {"org.opencontainers.image.revision": COMMIT}, {"traefik.enable": "true"})

    def test_literal_compose_preserves_dollars_through_real_config_parser(self):
        literal = "literal$one ${UNTRUSTED} two$$three"
        value = {"services": {"opsolid": {"image": "synthetic:never-run", "environment": {"VALUE": literal}}}}
        encoded = cutover.literal_compose(value)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder); (path/"empty.env").write_text(""); (path/"compose.json").write_text(json.dumps(encoded))
            result = subprocess.run(["docker", "compose", "--project-name", "opsolid-synthetic", "--env-file", str(path/"empty.env"), "-f", str(path/"compose.json"), "config", "--format", "json"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
            self.assertEqual(result.returncode, 0)
            rendered = json.loads(result.stdout)["services"]["opsolid"]["environment"]["VALUE"]
            self.assertEqual(rendered, literal.replace("$", "$$"))


class ApplicationOrchestration(unittest.TestCase):
    def run_apply(self, execute=False, failure=None, initial="old", direction="forward", rollback_failure=None, guard_drift=None, existing=False):
        before = app()
        if existing:
            before["Config"]["Env"][0] = f"DATABASE_URL=postgresql://{ROLE}:synthetic%24value@opsolid-db:5432/opsolid?schema=public"
        env = cutover.existing_environment(before, COMMIT)[0] if existing else cutover.next_environment(before, {"role": ROLE, "password": "y"*48}, COMMIT)
        def recreated(image, identity, environment):
            value = copy.deepcopy(before)
            value.update(Id=identity*64, Image=image)
            value["Config"].update(Image=image, Hostname=identity*12, Env=[key+"="+item for key,item in environment.items()])
            network = value["NetworkSettings"]["Networks"]["opsolid-website_internal"]
            network.update(Aliases=["opsolid-app", "opsolid", identity*12], DNSNames=["opsolid-app", identity*12])
            if image == NEW:
                value["Config"]["Labels"]["org.opencontainers.image.revision"] = COMMIT
            return value
        after = recreated(NEW, "f", env)
        restored = recreated(OLD, "9", cutover.candidate.environment_map(before["Config"]["Env"]))
        db = {"Id": "database"}
        snapshot = {"baseline": {"app": before, "database": db}, "expected": {"app": {"id": before["Id"], "image": OLD}, "database": {"id": "database"}},
                    "originals": {"source": "old"}, "others": [["database", "image", "started", True]],
                    "forward_env": env, "rollback_env": dict(item.split("=",1) for item in before["Config"]["Env"]),
                    "candidate_image": NEW, "commit": COMMIT, "candidate_image_labels": {"org.opencontainers.image.revision": COMMIT},
                    "explicit_labels": {"traefik.enable": "true"},
                    "role_state": "/var/backups/opsolid/runtime-role-synthetic", "role_state_hashes": {"validation.json": "hash", "credential.json": "hash", "provisioned.json": "hash"}}
        if existing:
            del snapshot["role_state"]
            del snapshot["role_state_hashes"]
            snapshot.update(preparation="existing-runtime-v1", runtime_role=ROLE,
                            predecessor={"state": str(STATE), "manifest_sha256": "d"*64})
        calls = []
        current = None if initial == "absent" else copy.deepcopy(after if initial != "old" else before)
        if initial == "old-drift":
            current = copy.deepcopy(restored)
            current["State"]["Running"] = False
            current["Config"]["Cmd"] = ["drift"]
        if initial == "candidate-drift":
            current["Config"]["Env"] = ["unreviewed=drift"]
            current["Config"]["Cmd"] = ["drift"]
            current["State"]["Running"] = False
        if initial in ("wrong-image", "wrong-name", "wrong-project", "wrong-service"):
            if initial == "wrong-image": current["Image"] = "sha256:"+"8"*64
            elif initial == "wrong-name": current["Name"] = "/unrelated"
            else: current["Config"]["Labels"]["com.docker.compose."+initial.removeprefix("wrong-")] = "unrelated"
        phase = None
        def run(args, **_):
            nonlocal current, phase
            calls.append(args)
            if args[:2] == ["image", "inspect"]:
                return json.dumps([{"Id": args[2], "Config": {"Labels": {"org.opencontainers.image.revision": COMMIT}, "Env": []}}]).encode()
            phase = "rollback" if str(STATE/"rollback.json") in args else "forward"
            current = copy.deepcopy(restored if phase == "rollback" else after)
            fault = rollback_failure if phase == "rollback" else failure
            if fault in ("absent", "missing-after-up"): current = None
            elif fault == "health": current["State"]["Health"]["Status"] = "unhealthy"
            elif fault == "runtime": current["Config"]["Cmd"] = ["drift"]
            if fault in ("compose", "absent"):
                raise cutover.backup.ProofError("cutover_command_failed")
            return b""
        def read(*_, **__):
            return b"failed" if (rollback_failure if phase == "rollback" else failure) == "read" else b"read_only_app_proof_ok"
        def hashes():
            return {"source": "changed" if guard_drift == "source" or (phase and failure == "source") else "old"}
        def others(excluded):
            self.assertEqual(excluded, current["Id"] if current else None)
            return [] if guard_drift == "others" or (phase and failure == "others") else snapshot["others"]
        with patch.object(cutover, "load_packet", return_value=snapshot), \
             patch.object(cutover, "original_hashes", side_effect=hashes), patch.object(cutover, "current_app", side_effect=lambda: current), \
             patch.object(cutover.backup, "inspect", side_effect=lambda _: {"Id": "changed"} if guard_drift == "database" or (phase and failure == "database") else db), patch.object(cutover.backup, "validate_production"), \
             patch.object(cutover.backup, "fingerprint", side_effect=lambda value: value["Id"]), patch.object(cutover.backup, "unchanged"), \
             patch.object(cutover, "other_containers", side_effect=others), patch.object(cutover.role, "digest_file", return_value="hash"), \
             patch.object(cutover.backup, "secure_path"), patch.object(cutover, "run", side_effect=run), \
             patch.object(cutover.candidate, "private_exec", side_effect=read) as read_proof, \
             patch.object(cutover.role, "write_private") as persist:
            result, error = None, None
            try:
                result = cutover.apply_packet(STATE, direction, execute)
            except cutover.backup.ProofError as caught:
                error = str(caught)
        return result, error, calls, read_proof, persist

    def test_dry_run_never_calls_up_or_database_probes(self):
        result, error, calls, read_proof, persist = self.run_apply()
        self.assertIsNone(error)
        self.assertEqual(result["stage"], "reviewed_packet_ready")
        self.assertFalse(any("up" in call for call in calls))
        read_proof.assert_not_called()
        persist.assert_not_called()

    def test_apply_verifies_read_only_runtime_and_non_target_invariants(self):
        result, error, calls, read_proof, persist = self.run_apply(execute=True)
        self.assertIsNone(error)
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["database_unchanged"])
        self.assertTrue(result["other_containers_unchanged"])
        self.assertTrue(result["original_files_unchanged"])
        self.assertEqual(sum("up" in call for call in calls), 1)
        read_proof.assert_called_once()
        persist.assert_called_once()
        self.assertNotIn("y"*48, json.dumps(result))
        self.assertNotIn("y"*48, json.dumps(calls))

    def test_each_forward_failure_automatically_restores_and_retains_original_error(self):
        for failure, code in (("compose", "cutover_command_failed"), ("absent", "cutover_command_failed"), ("missing-after-up", "app_missing_after_compose"), ("health", "app_not_healthy"), ("runtime", "app_runtime_setting_drift"), ("read", "app_database_read_proof_failed")):
            with self.subTest(failure=failure):
                result, error, calls, _, persist = self.run_apply(execute=True, failure=failure)
                self.assertIsNone(error)
                self.assertFalse(result["ok"])
                self.assertEqual(result["code"], code)
                self.assertTrue(result["rollback_attempted"])
                self.assertTrue(result["rollback_ok"], result)
                self.assertEqual(result["rollback_stage"], "verified")
                self.assertEqual(sum("up" in call for call in calls), 2)
                self.assertIn("--force-recreate", [call for call in calls if "up" in call][-1])
                persist.assert_called_once()

    def test_explicit_rollback_recovers_absent_candidate_drift_and_old_drift(self):
        for initial in ("absent", "candidate-drift", "old-drift"):
            with self.subTest(initial=initial):
                result, error, calls, read_proof, _ = self.run_apply(execute=True, direction="rollback", initial=initial)
                self.assertIsNone(error)
                self.assertTrue(result["ok"], result)
                self.assertEqual(sum("up" in call for call in calls), 1)
                read_proof.assert_called_once()

    def test_unrelated_app_identity_refuses_recovery_before_compose(self):
        for initial in ("wrong-image", "wrong-name", "wrong-project", "wrong-service"):
            with self.subTest(initial=initial):
                result, error, calls, read_proof, persist = self.run_apply(execute=True, direction="rollback", initial=initial)
                self.assertIsNone(result)
                self.assertIsNotNone(error)
                self.assertFalse(any("up" in call for call in calls))
                read_proof.assert_not_called()
                persist.assert_not_called()

    def test_rollback_failure_never_claims_restoration_or_overwrites_forward_error(self):
        for failure in ("compose", "health", "read", "runtime", "absent"):
            with self.subTest(failure=failure):
                result, error, calls, _, _ = self.run_apply(execute=True, failure="health", rollback_failure=failure)
                self.assertIsNone(error)
                self.assertEqual(result["code"], "app_not_healthy")
                self.assertFalse(result["ok"])
                self.assertFalse(result["rollback_ok"])
                self.assertTrue(result["manual_review_required"])
                self.assertTrue(result["rollback_code"])
                self.assertEqual(sum("up" in call for call in calls), 2)

    def test_explicit_rollback_failure_requires_manual_review(self):
        result, error, calls, _, _ = self.run_apply(execute=True, direction="rollback", initial="candidate-drift", rollback_failure="health")
        self.assertIsNone(error)
        self.assertFalse(result["ok"])
        self.assertTrue(result["manual_review_required"])
        self.assertEqual(result["code"], "app_not_healthy")
        self.assertEqual(sum("up" in call for call in calls), 1)

    def test_non_target_drift_blocks_forward_and_explicit_recovery(self):
        for direction in ("forward", "rollback"):
            for drift in ("source", "database", "others"):
                with self.subTest(direction=direction, drift=drift):
                    result, error, calls, read_proof, persist = self.run_apply(execute=True, direction=direction, guard_drift=drift)
                    self.assertIsNone(result)
                    self.assertIsNotNone(error)
                    self.assertFalse(any("up" in call for call in calls))
                    read_proof.assert_not_called()
                    persist.assert_not_called()

    def test_postflight_non_target_drift_reports_guarded_rollback_failure(self):
        for drift in ("source", "database", "others"):
            with self.subTest(drift=drift):
                result, error, calls, _, _ = self.run_apply(execute=True, failure=drift)
                self.assertIsNone(error)
                self.assertFalse(result["ok"])
                self.assertTrue(result["rollback_attempted"])
                self.assertFalse(result["rollback_ok"])
                self.assertEqual(result["rollback_stage"], "preflight")
                self.assertEqual(sum("up" in call for call in calls), 1)

    def test_existing_runtime_is_revalidated_before_apply_and_forward_failures_rollback(self):
        for failure in (None, "compose", "health", "read"):
            with self.subTest(failure=failure), patch.object(cutover, "predecessor_config") as predecessor, patch.object(cutover, "verify_existing_role") as role_probe:
                result, error, calls, _, _ = self.run_apply(execute=True, existing=True, failure=failure)
                self.assertIsNone(error)
                predecessor.assert_called_once()
                role_probe.assert_called_once()
                self.assertEqual(result["ok"], failure is None)
                self.assertEqual(sum("up" in call for call in calls), 1 if failure is None else 2)
                if failure:
                    self.assertTrue(result["rollback_ok"])

    def test_failed_existing_role_or_predecessor_check_never_recreates_app(self):
        for guard in ("predecessor_config", "verify_existing_role"):
            with self.subTest(guard=guard), patch.object(cutover, "predecessor_config"), patch.object(cutover, "verify_existing_role"), patch.object(cutover, guard, side_effect=cutover.backup.ProofError("guard_failed")):
                result, error, calls, _, persist = self.run_apply(execute=True, existing=True)
                self.assertIsNone(result)
                self.assertEqual(error, "guard_failed")
                self.assertFalse(any("up" in call for call in calls))
                persist.assert_not_called()

    def test_existing_rollback_does_not_depend_on_predecessor_or_role_provisioning_files(self):
        with patch.object(cutover, "predecessor_config", side_effect=AssertionError("not needed for recovery")), patch.object(cutover, "verify_existing_role", side_effect=AssertionError("no forward probe in rollback")):
            result, error, calls, _, _ = self.run_apply(execute=True, direction="rollback", initial="candidate-drift", existing=True)
            self.assertIsNone(error)
            self.assertTrue(result["ok"])
            self.assertEqual(sum("up" in call for call in calls), 1)


class ExistingRuntimeContracts(unittest.TestCase):
    def fixture(self, folder):
        state = folder / ("app-cutover-"+"1"*24)
        state.mkdir()
        current = app()
        current["Config"]["Env"][0] = f"DATABASE_URL=postgresql://{ROLE}:synthetic%24value@opsolid-db:5432/opsolid?schema=public&connection_limit=5"
        current["Config"]["Labels"].update({"com.docker.compose.project.config_files": f"{state}/base.json,{state}/forward.json", "com.docker.compose.project.working_dir": str(cutover.PROJECT)})
        database = copy.deepcopy(current)
        database.update(Id="7"*64, Name="/opsolid-db", Image=cutover.backup.PG_IMAGE)
        env = cutover.candidate.environment_map(current["Config"]["Env"])
        base = config()
        base["services"]["opsolid"].update(image=OLD, environment=cutover.literal_compose(env))
        previous = {"baseline": {"app": current, "database": database}, "originals": {"source": "unchanged"},
                    "expected": {"app": {"image": OLD}}, "rollback_env": env,
                    "candidate_image": OLD, "forward_env": env, "candidate_image_labels": {}, "explicit_labels": {"traefik.enable": "true"}}
        values = {"base.json": base, "forward.json": {"services": {"opsolid": {"image": OLD, "environment": {}}}}, "rollback.json": {}, "snapshot.json": previous}
        for name, value in values.items():
            (state/name).write_text(json.dumps(value), encoding="utf-8")
        (state/"empty.env").write_text("")
        self.manifest(state)
        reference = {"state": str(state), "manifest_sha256": cutover.role.digest_file(state/"manifest.json")}
        return state, reference, current, database, base

    def manifest(self, state, script=None):
        (state/"manifest.json").write_text(json.dumps({"script_sha256": script or cutover.role.digest_file(Path(cutover.__file__)), "files": {key: cutover.role.digest_file(state/key) for key in cutover.FILES}}), encoding="utf-8")

    def test_environment_and_packet_preserve_database_url_bytes_and_default_off(self):
        current = app()
        url = f"postgresql://{ROLE}:synthetic%24value@opsolid-db:5432/opsolid?connection_limit=5&schema=public"
        current["Config"]["Env"][0] = "DATABASE_URL="+url
        before = cutover.candidate.environment_map(current["Config"]["Env"])
        env, name = cutover.existing_environment(current, COMMIT)
        self.assertEqual(name, ROLE)
        self.assertEqual(env, {**before, "GIT_COMMIT": COMMIT})
        base, forward, rollback = cutover.packet_with_environment(config(), current, env, NEW, COMMIT)
        self.assertEqual(env["DATABASE_URL"], url)
        self.assertEqual(forward["services"]["opsolid"]["environment"]["DATABASE_URL"], cutover.literal_compose(url))
        self.assertEqual(rollback["services"]["opsolid"]["environment"], cutover.literal_compose(before))
        for value in ("true", "TRUE", "1"):
            changed = copy.deepcopy(current); changed["Config"]["Env"].append("OPSO_WEB_ENABLED="+value)
            with self.subTest(value=value), self.assertRaisesRegex(cutover.backup.ProofError, "activation_unreviewed"):
                cutover.existing_environment(changed, COMMIT)
        current["Config"]["Env"][0] = "DATABASE_URL=postgresql://owner:synthetic@opsolid-db/opsolid"
        with self.assertRaisesRegex(cutover.backup.ProofError, "role_name_invalid"):
            cutover.existing_environment(current, COMMIT)

    def test_role_proof_uses_only_existing_connection_and_read_only_catalog_assertions(self):
        with patch.object(cutover.candidate, "private_exec", return_value=b"existing_runtime_read_only_ok") as execute, patch.object(cutover.role, "sql", side_effect=AssertionError("no admin SQL")):
            cutover.verify_existing_role(app(), ROLE)
        self.assertEqual(execute.call_args.args, (app()["Id"], "node"))
        payload = execute.call_args.kwargs["payload"].decode()
        self.assertIn('SET TRANSACTION READ ONLY', payload)
        self.assertIn('session_user=', payload)
        self.assertIn('role_flags_invalid', payload)
        self.assertIn('effective_table_privilege_mismatch', payload)
        self.assertNotIn('DATABASE_URL', payload)
        statements, _ = json.JSONDecoder().raw_decode(payload.split('for(const sql of ', 1)[1])
        self.assertEqual(statements[0], 'SET TRANSACTION READ ONLY')
        self.assertEqual(statements[1:3], ["SET LOCAL statement_timeout='5s'", "SET LOCAL lock_timeout='2s'"])
        self.assertTrue(all(sql.startswith('DO $proof$ ') and sql.count('DO $proof$') == 1 for sql in statements[3:]))
        executable = re.sub(r"'(?:''|[^'])*'", "''", '\n'.join(statements))
        for mutation in ('CREATE ROLE', 'GRANT ', 'REVOKE ', 'ALTER ', 'INSERT ', 'UPDATE ', 'DELETE ', 'TRUNCATE ', 'provision_sql'):
            self.assertTrue(mutation not in executable, f'unexpected SQL mutation: {mutation}')
        with patch.object(cutover.candidate, "private_exec", return_value=b"untrusted output"), self.assertRaisesRegex(cutover.backup.ProofError, "read_only_proof_failed"):
            cutover.verify_existing_role(app(), ROLE)

    def test_predecessor_binds_manifest_private_compose_live_runtime_and_database(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state, reference, current, database, config_value = self.fixture(root)
            with patch.object(cutover.backup, "BASE", root), patch.object(cutover.backup, "secure_path"), patch.object(cutover, "original_hashes", return_value={"source": "unchanged"}), patch.object(cutover, "run", return_value=json.dumps(config_value).encode()) as run:
                self.assertEqual(cutover.predecessor_config(reference, current, database), config_value)
                self.assertTrue(all('up' not in item.args[0] for item in run.call_args_list))
                for drift in ("manifest", "source-label", "environment", "image", "database"):
                    changed_ref, changed_app, changed_db = copy.deepcopy(reference), copy.deepcopy(current), copy.deepcopy(database)
                    if drift == "manifest": changed_ref["manifest_sha256"] = "0"*64
                    elif drift == "source-label": changed_app["Config"]["Labels"]["com.docker.compose.project.config_files"] = str(cutover.COMPOSE)
                    elif drift == "environment": changed_app["Config"]["Env"].append("UNREVIEWED=yes")
                    elif drift == "image": changed_app["Image"] = NEW
                    else: changed_db["Id"] = "9"*64
                    with self.subTest(drift=drift), self.assertRaises(cutover.backup.ProofError):
                        cutover.predecessor_config(changed_ref, changed_app, changed_db)
                (state/"forward.json").write_text("{}")
                with self.assertRaisesRegex(cutover.backup.ProofError, "packet_changed"):
                    cutover.predecessor_config(reference, current, database)

    def test_predecessor_database_may_only_have_restarted_since_its_baseline(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state, reference, current, database, config_value = self.fixture(root)
            restarted = copy.deepcopy(database)
            restarted["State"]["StartedAt"] = "after-host-reboot"
            restarted["NetworkSettings"]["Networks"]["opsolid-website_internal"].update(EndpointID="new", IPAddress="192.0.2.9", MacAddress="02:42:c0:00:02:09")
            self.assertNotEqual(cutover.backup.fingerprint(restarted), cutover.backup.fingerprint(database))
            with patch.object(cutover.backup, "BASE", root), patch.object(cutover.backup, "secure_path"), patch.object(cutover, "original_hashes", return_value={"source": "unchanged"}), patch.object(cutover, "run", return_value=json.dumps(config_value).encode()):
                self.assertEqual(cutover.predecessor_config(reference, current, restarted), config_value)
                for drift in ("id", "image", "environment", "host-config", "mount", "network", "extra-network"):
                    changed = copy.deepcopy(restarted)
                    networks = changed["NetworkSettings"]["Networks"]
                    if drift == "id": changed["Id"] = "9"*64
                    elif drift == "image": changed["Image"] = NEW
                    elif drift == "environment": changed["Config"]["Env"].append("POSTGRES_PASSWORD=changed")
                    elif drift == "host-config": changed["HostConfig"]["Privileged"] = True
                    elif drift == "mount": changed["Mounts"][0]["Source"] = "/var/lib/elsewhere"
                    elif drift == "network": networks["opsolid-website_internal"]["NetworkID"] = "other"
                    else: networks["root_default"] = {"NetworkID": "default"}
                    with self.subTest(drift=drift), self.assertRaisesRegex(cutover.backup.ProofError, "predecessor_database_drift"):
                        cutover.predecessor_config(reference, current, changed)

    def test_restarted_database_may_report_unset_dns_lists_as_empty(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state, _, current, database, config_value = self.fixture(root)
            database["HostConfig"].update(Dns=None, DnsOptions=None, DnsSearch=None, CapAdd=None)
            snapshot = json.loads((state/"snapshot.json").read_text())
            snapshot["baseline"]["database"] = database
            (state/"snapshot.json").write_text(json.dumps(snapshot), encoding="utf-8")
            self.manifest(state)
            reference = {"state": str(state), "manifest_sha256": cutover.role.digest_file(state/"manifest.json")}
            restarted = copy.deepcopy(database)
            restarted["State"]["StartedAt"] = "after-host-reboot"
            restarted["HostConfig"].update(Dns=[], DnsOptions=[], DnsSearch=[])
            self.assertNotEqual(cutover.backup.fingerprint(restarted), cutover.backup.fingerprint(database))
            with patch.object(cutover.backup, "BASE", root), patch.object(cutover.backup, "secure_path"), patch.object(cutover, "original_hashes", return_value={"source": "unchanged"}), patch.object(cutover, "run", return_value=json.dumps(config_value).encode()):
                self.assertEqual(cutover.predecessor_config(reference, current, restarted), config_value)
                for drift in ({"Dns": ["198.51.100.1"]}, {"DnsOptions": ["ndots:1"]}, {"DnsSearch": ["example.test"]}, {"Dns": ""}, {"CapAdd": []}, {"CapAdd": ["SYS_ADMIN"]}, {"Privileged": True}):
                    changed = copy.deepcopy(restarted)
                    changed["HostConfig"].update(drift)
                    with self.subTest(drift=drift), self.assertRaisesRegex(cutover.backup.ProofError, "predecessor_database_drift"):
                        cutover.predecessor_config(reference, current, changed)

    def moved_fixture(self, root):
        """The pinned packet after a host move: recreated containers and a rotated .env."""
        state, _, current, database, base = self.fixture(root)
        project = root/"project"; project.mkdir()
        compose, env, env_copy = project/"docker-compose.yml", project/".env", project/".env.copy"
        compose.write_text("services: {}\n")
        recorded_env = b"# synthetic\nOPSOLID_DB_PASSWORD=before\nJWT_SECRET=unchanged\nDATABASE_URL=postgresql://owner:before@opsolid-db:5432/opsolid\n"
        env_copy.write_bytes(recorded_env)
        env.write_bytes(recorded_env.replace(b"=before", b"=after").replace(b":before@", b":after@"))
        db_labels = {"com.docker.compose.project": "opsolid-website", "com.docker.compose.service": "opsolid-db", "com.docker.compose.version": "5.1.3",
                     "com.docker.compose.project.config_files": str(cutover.COMPOSE), "com.docker.compose.project.working_dir": str(cutover.PROJECT),
                     "com.docker.compose.image": "sha256:"+"1"*64, "com.docker.compose.replace": "old", "org.example.reviewed": "yes",
                     "com.docker.compose.config-hash": "db-config", "com.docker.compose.oneoff": "False", "com.docker.compose.container-number": "1", "com.docker.compose.depends_on": ""}
        database["Config"].update(Hostname="7"*12, Labels=db_labels, Env=["POSTGRES_USER=owner", "POSTGRES_PASSWORD=bootstrap", "PGDATA=/var/lib/postgresql/data/pgdata"])
        database["HostConfig"].update(Dns=[], DnsOptions=[], DnsSearch=[])
        database["NetworkSettings"]["Networks"] = {"opsolid-website_internal": {"NetworkID": "old-internal", "Aliases": ["opsolid-db", "7"*12], "DNSNames": ["opsolid-db", "7"*12], "IPAddress": "192.0.2.7", "EndpointID": "old"}}
        snapshot = json.loads((state/"snapshot.json").read_text())
        snapshot["baseline"]["database"] = database
        snapshot["originals"] = {str(compose): cutover.role.digest_file(compose), str(env): cutover.role.digest_file(env_copy)}
        (state/"snapshot.json").write_text(json.dumps(snapshot), encoding="utf-8")
        self.manifest(state)
        reference = {"state": str(state), "manifest_sha256": cutover.role.digest_file(state/"manifest.json")}
        moved_app = copy.deepcopy(current)
        moved_app.update(Id="8"*64)
        moved_app["Config"]["Hostname"] = "8"*12
        moved_app["Config"]["Labels"].update({"com.docker.compose.project.working_dir": str(state), "com.docker.compose.config-hash": "new-host"})
        moved_app["NetworkSettings"]["Networks"]["opsolid-website_internal"].update(NetworkID="new-internal", EndpointID="new", IPAddress="192.0.2.8", Aliases=["opsolid-app", "opsolid", "8"*12], DNSNames=["opsolid-app", "8"*12])
        moved_db = copy.deepcopy(database)
        moved_db.update(Id="9"*64)
        moved_db["State"]["StartedAt"] = "on-new-host"
        moved_db["Config"].update(Hostname="9"*12, Env=list(reversed(database["Config"]["Env"])))
        moved_db["Config"]["Labels"] = {**{key: value for key, value in db_labels.items() if key != "com.docker.compose.replace"},
                                        "com.docker.compose.version": "5.8.0", "com.docker.compose.image": "sha256:"+"2"*64, "com.docker.compose.project.environment_file": f"{state}/empty.env",
                                        "com.docker.compose.project.config_files": f"{state}/base.json,{state}/forward.json", "com.docker.compose.project.working_dir": str(state)}
        moved_db["HostConfig"].update(Dns=None, DnsOptions=None, DnsSearch=None)
        moved_db["NetworkSettings"]["Networks"]["opsolid-website_internal"].update(NetworkID="new-internal", EndpointID="new", IPAddress="192.0.2.9", Aliases=["opsolid-db", "9"*12], DNSNames=["opsolid-db", "9"*12])
        move = {"env_copy": env_copy, "env_keys": frozenset({b"DATABASE_URL", b"OPSOLID_DB_PASSWORD"})}
        return SimpleNamespace(state=state, reference=reference, app=moved_app, database=moved_db, base=base, move=move, compose=compose, env=env, env_copy=env_copy, baseline_app=current, baseline_db=database)

    def moved_patches(self, root, case, moves):
        stack = contextlib.ExitStack()
        for target, name, value in ((cutover.backup, "BASE", root), (cutover, "COMPOSE", case.compose), (cutover, "ENV", case.env),
                                    (cutover, "HOST_MOVES", moves), (cutover, "run", lambda *_a, **_k: json.dumps(case.base).encode())):
            stack.enter_context(patch.object(target, name, value))
        stack.enter_context(patch.object(cutover.backup, "secure_path"))
        return stack

    def test_host_move_is_accepted_only_for_the_pinned_predecessor(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            case = self.moved_fixture(root)
            with self.moved_patches(root, case, {case.state: case.move}):
                self.assertEqual(cutover.predecessor_config(case.reference, case.app, case.database), case.base)
                # A plain quoted value and an unchanged .env also pass on the pinned path.
                case.env.write_bytes(case.env.read_bytes().replace(b"OPSOLID_DB_PASSWORD=after", b'OPSOLID_DB_PASSWORD="after"'))
                self.assertEqual(cutover.predecessor_config(case.reference, case.app, case.database), case.base)
                case.env.write_bytes(case.env_copy.read_bytes())
                self.assertEqual(cutover.predecessor_config(case.reference, case.app, case.database), case.base)
            # CRLF line endings: the same rule per line.
            case = self.moved_fixture(Path(tempfile.mkdtemp(dir=folder)).resolve())
            crlf = case.env_copy.read_bytes().replace(b"\n", b"\r\n")
            case.env_copy.write_bytes(crlf)
            case.env.write_bytes(crlf.replace(b"=before", b"=after").replace(b":before@", b":after@"))
            snapshot = json.loads((case.state/"snapshot.json").read_text())
            snapshot["originals"][str(case.env)] = cutover.role.digest_file(case.env_copy)
            (case.state/"snapshot.json").write_text(json.dumps(snapshot), encoding="utf-8")
            self.manifest(case.state)
            case.reference["manifest_sha256"] = cutover.role.digest_file(case.state/"manifest.json")
            with self.moved_patches(case.state.parent, case, {case.state: case.move}):
                self.assertEqual(cutover.predecessor_config(case.reference, case.app, case.database), case.base)
            case = self.moved_fixture(Path(tempfile.mkdtemp(dir=folder)).resolve())
            root = case.state.parent
            other = root/("app-cutover-"+"2"*24)
            for moves, code in (({}, "original_compose_or_env_changed"), ({other: case.move}, "original_compose_or_env_changed")):
                with self.subTest(moves=sorted(map(str, moves))), self.moved_patches(root, case, moves), self.assertRaisesRegex(cutover.backup.ProofError, code):
                    cutover.predecessor_config(case.reference, case.app, case.database)
            # Without the pin, each kind of move difference fails on its own.
            case.env.write_bytes(case.env_copy.read_bytes())
            for name, app_value, db_value, code in (
                    ("database", case.baseline_app, case.database, "predecessor_database_drift"),
                    ("working-dir", case.app, case.baseline_db, "private_compose_source_mismatch")):
                with self.subTest(name=name), self.moved_patches(root, case, {}), self.assertRaisesRegex(cutover.backup.ProofError, code):
                    cutover.predecessor_config(case.reference, app_value, db_value)
            network_only = copy.deepcopy(case.app)
            network_only["Config"]["Labels"]["com.docker.compose.project.working_dir"] = str(cutover.PROJECT)
            with self.moved_patches(root, case, {}), self.assertRaisesRegex(cutover.backup.ProofError, "app_runtime_setting_drift"):
                cutover.predecessor_config(case.reference, network_only, case.baseline_db)
            # Post-flight and rollback keep the strict comparison by default.
            env = cutover.candidate.environment_map(case.app["Config"]["Env"])
            with self.assertRaisesRegex(cutover.backup.ProofError, "app_runtime_setting_drift"):
                cutover.verify_app(case.baseline_app, case.app, OLD, env, {}, {"traefik.enable": "true"})
            cutover.verify_app(case.baseline_app, case.app, OLD, env, {}, {"traefik.enable": "true"}, host_moved=True)

    def test_host_move_still_rejects_every_unreviewed_difference(self):
        def env_edit(transform):
            return lambda case: case.env.write_bytes(transform(case.env.read_bytes()))
        def db(change):
            def apply(case): change(case.database)
            return apply
        def app_change(change):
            def apply(case): change(case.app)
            return apply
        drifts = {
            "env-other-key": (env_edit(lambda data: data.replace(b"JWT_SECRET=unchanged", b"JWT_SECRET=changed")), "host_move_env_change_unreviewed"),
            "env-line-added": (env_edit(lambda data: data + b"UNREVIEWED=yes\n"), "host_move_env_change_unreviewed"),
            "env-line-removed": (env_edit(lambda data: data.replace(b"JWT_SECRET=unchanged\n", b"")), "host_move_env_change_unreviewed"),
            "env-key-renamed": (env_edit(lambda data: data.replace(b"DATABASE_URL=", b"DATABASE_URI=")), "host_move_env_change_unreviewed"),
            "env-trailing-newline": (env_edit(lambda data: data.rstrip(b"\n")), "host_move_env_change_unreviewed"),
            "env-open-quote": (env_edit(lambda data: data.replace(b"OPSOLID_DB_PASSWORD=after", b'OPSOLID_DB_PASSWORD="after')), "host_move_env_value_unsafe"),
            "env-interpolation": (env_edit(lambda data: data.replace(b":after@", b":${JWT_SECRET}@")), "host_move_env_value_unsafe"),
            "env-inline-comment": (env_edit(lambda data: data.replace(b"OPSOLID_DB_PASSWORD=after", b"OPSOLID_DB_PASSWORD=after #x")), "host_move_env_value_unsafe"),
            "env-backslash": (env_edit(lambda data: data.replace(b"OPSOLID_DB_PASSWORD=after", b"OPSOLID_DB_PASSWORD=after\\")), "host_move_env_value_unsafe"),
            "env-copy-changed": (lambda case: case.env_copy.write_bytes(case.env_copy.read_bytes() + b"#\n"), "host_move_env_copy_mismatch"),
            "compose-changed": (lambda case: case.compose.write_text("services: {changed: {}}\n"), "original_compose_or_env_changed"),
            "db-image": (db(lambda value: value.update(Image=NEW)), "predecessor_database_drift"),
            "db-env-value": (db(lambda value: value["Config"]["Env"].__setitem__(0, "PGDATA=/elsewhere")), "predecessor_database_drift"),
            "db-env-added": (db(lambda value: value["Config"]["Env"].append("UNREVIEWED=yes")), "predecessor_database_drift"),
            "db-command": (db(lambda value: value["Config"].update(Cmd=["postgres", "-c", "unreviewed=on"])), "predecessor_database_drift"),
            "db-published-port": (db(lambda value: value["HostConfig"].update(PortBindings={"5432/tcp": [{"HostIp": "0.0.0.0", "HostPort": "5432"}]})), "predecessor_database_drift"),
            "db-privileged": (db(lambda value: value["HostConfig"].update(Privileged=True)), "predecessor_database_drift"),
            "db-dns-server": (db(lambda value: value["HostConfig"].update(Dns=["198.51.100.1"])), "predecessor_database_drift"),
            "db-mount": (db(lambda value: value["Mounts"][0].update(Source="/var/lib/elsewhere")), "predecessor_database_drift"),
            "db-extra-network": (db(lambda value: value["NetworkSettings"]["Networks"].update(root_default={"NetworkID": "default"})), "predecessor_database_drift"),
            "db-label": (db(lambda value: value["Config"]["Labels"].update({"org.example.reviewed": "no"})), "predecessor_database_drift"),
            "db-compose-service": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.service": "other"})), "predecessor_database_drift"),
            "db-compose-oneoff": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.oneoff": "True"})), "predecessor_database_drift"),
            "db-compose-config-hash": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.config-hash": "other"})), "predecessor_database_drift"),
            "db-compose-number": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.container-number": "2"})), "predecessor_database_drift"),
            "db-compose-depends-on": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.depends_on": "opsolid:service_started:false"})), "predecessor_database_drift"),
            "db-source-original": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.project.config_files": str(cutover.COMPOSE)})), "host_move_database_source_mismatch"),
            "db-source-dir": (db(lambda value: value["Config"]["Labels"].update({"com.docker.compose.project.working_dir": str(cutover.PROJECT)})), "host_move_database_source_mismatch"),
            "app-environment": (app_change(lambda value: value["Config"]["Env"].append("UNREVIEWED=yes")), "app_environment_drift"),
            "app-image": (app_change(lambda value: value.update(Image=NEW)), "app_identity_mismatch"),
            "app-privileged": (app_change(lambda value: value["HostConfig"].update(Privileged=True)), "app_runtime_setting_drift"),
            "app-extra-network": (app_change(lambda value: value["NetworkSettings"]["Networks"].update(root_default={"NetworkID": "default"})), "app_runtime_setting_drift"),
            "app-working-dir": (app_change(lambda value: value["Config"]["Labels"].update({"com.docker.compose.project.working_dir": "/tmp/elsewhere"})), "private_compose_source_mismatch"),
        }
        with tempfile.TemporaryDirectory() as folder:
            for name, (change, code) in drifts.items():
                case = self.moved_fixture(Path(tempfile.mkdtemp(dir=folder)).resolve())
                change(case)
                with self.subTest(drift=name), self.moved_patches(case.state.parent, case, {case.state: case.move}), self.assertRaisesRegex(cutover.backup.ProofError, code):
                    cutover.predecessor_config(case.reference, case.app, case.database)

    def test_packet_prepared_after_host_move_is_strict_again(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            case = self.moved_fixture(root)
            expected = {"app": {"id": case.app["Id"], "image": OLD}, "database": {"id": case.database["Id"]}}
            path = root/"expected.json"; path.write_text(json.dumps(expected))
            args = SimpleNamespace(expected=path, current_state=case.state, current_manifest_sha256=case.reference["manifest_sha256"], candidate_image=NEW, commit=COMMIT)
            def run(command, **_):
                if command[:2] == ["image", "inspect"]:
                    return json.dumps([{"Id": command[2], "Config": {"Labels": {"org.opencontainers.image.revision": COMMIT}, "Env": []}}]).encode()
                self.assertIn("config", command); self.assertNotIn("up", command)
                paths = [Path(command[index+1]) for index, value in enumerate(command) if value == "-f"]
                value = json.loads(paths[0].read_text()); overlay = json.loads(paths[1].read_text())
                for key, item in overlay.get("services", {}).get("opsolid", {}).items():
                    if key == "environment": value["services"]["opsolid"][key].update(item)
                    else: value["services"]["opsolid"][key] = item
                return json.dumps(value).encode()
            with self.moved_patches(root, case, {case.state: case.move}), patch.object(cutover, "run", side_effect=run), patch.object(cutover.backup, "validate_expected"), patch.object(cutover.backup, "production_snapshot", return_value={"app": case.app, "database": case.database}), patch.object(cutover.backup, "unchanged"), patch.object(cutover, "other_containers", return_value=[]), patch.object(cutover, "verify_existing_role"), patch.object(cutover, "current_app", return_value=case.app), patch.object(cutover.backup, "inspect", return_value=case.database), patch.object(cutover.backup, "validate_production"):
                fresh = cutover.prepare_existing(args)
                snapshot = cutover.load_packet(fresh)
                # The apply dry run enters the pinned predecessor check a second time.
                self.assertEqual(cutover.apply_packet(fresh, "forward", False), {"ok": True, "stage": "reviewed_packet_ready", "direction": "forward", "application_recreated": False})
                kept = case.env_copy.read_bytes(); case.env_copy.unlink()
                with self.assertRaisesRegex(cutover.backup.ProofError, "original_source_path_invalid"):
                    cutover.apply_packet(fresh, "forward", False)
                case.env_copy.write_bytes(kept)
                self.assertNotIn(fresh, cutover.HOST_MOVES)
                self.assertEqual(snapshot["originals"], cutover.original_hashes())
                self.assertNotEqual(snapshot["originals"][str(case.env)], cutover.role.digest_file(case.env_copy))
                self.assertEqual(snapshot["baseline"]["database"], case.database)
                # After a failed forward and its rollback, the next release checks the
                # new packet with the exact rules: the new host is now the baseline.
                restored = copy.deepcopy(case.app)
                restored["Config"]["Labels"].update({"com.docker.compose.project.config_files": f"{fresh}/base.json,{fresh}/rollback.json", "com.docker.compose.project.working_dir": str(cutover.PROJECT)})
                fresh_ref = {"state": str(fresh), "manifest_sha256": cutover.role.digest_file(fresh/"manifest.json")}
                cutover.predecessor_config(fresh_ref, restored, case.database)
                for drift in ("network-id", "database-labels", "env-rotated-again"):
                    app_value, db_value = copy.deepcopy(restored), copy.deepcopy(case.database)
                    if drift == "network-id": app_value["NetworkSettings"]["Networks"]["opsolid-website_internal"]["NetworkID"] = "third-host"
                    elif drift == "database-labels": db_value["Config"]["Labels"]["com.docker.compose.version"] = "9.9.9"
                    else: case.env.write_bytes(case.env.read_bytes().replace(b"=after", b"=again"))
                    with self.subTest(drift=drift), self.assertRaises(cutover.backup.ProofError):
                        cutover.predecessor_config(fresh_ref, app_value, db_value)

    def test_legacy_script_hash_is_accepted_only_for_exact_predecessor_not_apply(self):
        self.assertEqual(sorted(path.name for path in cutover.LEGACY_PREDECESSORS), ["app-cutover-1a6a38b57fda46b6b8c39eac", "app-cutover-1dbf5e41e3b843459ca7a7bd", "app-cutover-1f5ed7aa270c4db798cb19ce", "app-cutover-7353db231df54fe88a181280", "app-cutover-bc99883be8c14668b2527584", "app-cutover-d5434be240b94b7b934a886e"])
        self.assertEqual(cutover.LEGACY_PREDECESSORS[cutover.backup.BASE / "app-cutover-bc99883be8c14668b2527584"], "52fdfc1bf84442593c7ce30267136edaed7fa54d08b981ddc6d16907ab57da9c")
        self.assertEqual(cutover.LEGACY_PREDECESSORS[cutover.backup.BASE / "app-cutover-1dbf5e41e3b843459ca7a7bd"], "28c1622385abdf32e876a4d39f39285f05c01bed36ee8e42123baf08b1e9fb70")
        # The 2026-12-03 move is done: no packet gets the host-move tolerances any more.
        self.assertEqual(cutover.HOST_MOVES, {})
        self.assertTrue(all(path.parent == cutover.backup.BASE and re.fullmatch(r"[a-f0-9]{64}", digest) for path, digest in cutover.LEGACY_PREDECESSORS.items()))
        digests = list(cutover.LEGACY_PREDECESSORS.values())
        self.assertEqual(len(set(digests)), len(digests))
        self.assertEqual(cutover.LEGACY_PREDECESSORS[cutover.backup.BASE / "app-cutover-d5434be240b94b7b934a886e"], "bb958107c41acd80a24c0bcecb945c0798bb7a71863dce25873b35f47fa92f38")
        self.assertEqual(cutover.LEGACY_PREDECESSORS[cutover.backup.BASE / "app-cutover-7353db231df54fe88a181280"], "277725db2878ca0aed5d42c8a5acdc96bfbb2c8fe312272e1baa16a117fce104")
        for legacy, other in zip(digests, digests[1:] + digests[:1]):
            with self.subTest(legacy=legacy[:8]), tempfile.TemporaryDirectory() as folder:
                root = Path(folder).resolve()
                state, _, _, _, _ = self.fixture(root)
                self.manifest(state, legacy)
                with patch.object(cutover.backup, "BASE", root), patch.object(cutover.backup, "secure_path"):
                    with self.assertRaisesRegex(cutover.backup.ProofError, "manifest_invalid"):
                        cutover.load_packet(state, predecessor=True)
                    # Each digest is bound to the packet its executable wrote, never to another.
                    with patch.object(cutover, "LEGACY_PREDECESSORS", {state: other}), self.assertRaisesRegex(cutover.backup.ProofError, "manifest_invalid"):
                        cutover.load_packet(state, predecessor=True)
                    with patch.object(cutover, "LEGACY_PREDECESSORS", {state: legacy}):
                        self.assertIsInstance(cutover.load_packet(state, predecessor=True), dict)
                        with self.assertRaisesRegex(cutover.backup.ProofError, "manifest_invalid"):
                            cutover.load_packet(state)

    def test_prepare_existing_and_post_rollback_next_release_preserve_existing_role_and_packets(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state, reference, current, database, _ = self.fixture(root)
            old_hashes = {name: cutover.role.digest_file(state/name) for name in (*cutover.FILES, "manifest.json")}
            expected = {"app": {"id": current["Id"], "image": OLD}, "database": {"id": database["Id"]}}
            path = root/"expected.json"; path.write_text(json.dumps(expected))
            args = SimpleNamespace(expected=path, current_state=state, current_manifest_sha256=reference["manifest_sha256"], candidate_image=NEW, commit=COMMIT)
            def run(command, **_):
                if command[:2] == ["image", "inspect"]:
                    return json.dumps([{"Id": NEW, "Config": {"Labels": {"org.opencontainers.image.revision": COMMIT}, "Env": []}}]).encode()
                self.assertIn("config", command); self.assertNotIn("up", command)
                paths = [Path(command[index+1]) for index, value in enumerate(command) if value == "-f"]
                value = json.loads(paths[0].read_text()); overlay = json.loads(paths[1].read_text())
                for key, item in overlay.get("services", {}).get("opsolid", {}).items():
                    if key == "environment": value["services"]["opsolid"][key].update(item)
                    else: value["services"]["opsolid"][key] = item
                return json.dumps(value).encode()
            with patch.object(cutover.backup, "BASE", root), patch.object(cutover.backup, "secure_path"), patch.object(cutover.backup, "validate_expected"), patch.object(cutover.backup, "production_snapshot", return_value={"app": current, "database": database}), patch.object(cutover.backup, "unchanged"), patch.object(cutover, "original_hashes", return_value={"source": "unchanged"}), patch.object(cutover, "other_containers", return_value=[]), patch.object(cutover, "run", side_effect=run), patch.object(cutover, "verify_existing_role") as probe, patch.object(cutover, "load_role_state", side_effect=AssertionError("no old role proof")), patch.object(cutover.role, "sql", side_effect=AssertionError("no provisioning")):
                fresh = cutover.prepare_existing(args)
                snapshot = cutover.load_packet(fresh)
                probe.assert_called_once_with(current, ROLE)
                # A failed forward followed by successful rollback uses the NEW
                # packet's rollback overlay, while restoring the old image/env.
                restored = copy.deepcopy(current)
                restored["Config"]["Labels"]["com.docker.compose.project.config_files"] = f"{fresh}/base.json,{fresh}/rollback.json"
                restored_ref = {"state": str(fresh), "manifest_sha256": cutover.role.digest_file(fresh/"manifest.json")}
                restored_config = cutover.predecessor_config(restored_ref, restored, database)
                self.assertEqual(restored_config["services"]["opsolid"]["image"], OLD)
                for drift in ("forward-label", "candidate-image", "candidate-environment"):
                    invalid = copy.deepcopy(restored)
                    if drift == "forward-label": invalid["Config"]["Labels"]["com.docker.compose.project.config_files"] = f"{fresh}/base.json,{fresh}/forward.json"
                    elif drift == "candidate-image": invalid["Image"] = NEW
                    else: invalid["Config"]["Env"] = [key+"="+value for key, value in snapshot["forward_env"].items()]
                    with self.subTest(drift=drift), self.assertRaises(cutover.backup.ProofError):
                        cutover.predecessor_config(restored_ref, invalid, database)
                next_args = SimpleNamespace(**{**vars(args), "current_state": fresh, "current_manifest_sha256": restored_ref["manifest_sha256"]})
                with patch.object(cutover.backup, "production_snapshot", return_value={"app": restored, "database": database}):
                    next_state = cutover.prepare_existing(next_args)
                self.assertNotEqual(next_state, fresh)
                self.assertEqual(cutover.load_packet(next_state)["rollback_env"]["DATABASE_URL"], snapshot["rollback_env"]["DATABASE_URL"])
            self.assertNotEqual(fresh, state)
            self.assertEqual(snapshot["preparation"], "existing-runtime-v1")
            self.assertEqual(snapshot["predecessor"], reference)
            self.assertNotIn("role_state", snapshot)
            self.assertEqual(snapshot["forward_env"]["DATABASE_URL"], snapshot["rollback_env"]["DATABASE_URL"])
            self.assertEqual(snapshot["forward_env"], {**snapshot["rollback_env"], "GIT_COMMIT": COMMIT})
            self.assertEqual(old_hashes, {name: cutover.role.digest_file(state/name) for name in old_hashes})


class ReadProofContract(unittest.TestCase):
    PRELUDE = r"""
const Module = require('module');
const originalLoad = Module._load;
const mode = process.env.SYNTHETIC_CASE;
const seen = [];
class MockPrisma {
  async $queryRawUnsafe() {return [{current_user:'opsolid_runtime_test',session_user:'opsolid_runtime_test'}];}
  async $disconnect() {}
}
Module._load = function(name, ...args) {
  if (name==='./src/generated/prisma') return {PrismaClient:MockPrisma};
  return originalLoad.call(this,name,...args);
};
global.fetch = async (url, options) => {
  const path = new URL(url).pathname;
  if (!url.startsWith('http://127.0.0.1:3000/') || options.redirect!=='manual') throw new Error('unsafe_request');
  seen.push(path);
  if (path==='/api/health') return {status:200,json:async()=>({ok:true,dbOk:true,commit:'unknown'})};
  if (path!=='/') throw new Error('unexpected_path');
  const status = mode==='page_500' ? 500 : mode==='page_redirect' ? 307 : 200;
  const type = mode==='page_json' ? 'application/json' : 'text/html; charset=utf-8';
  return {status,headers:{get:()=>type},body:{cancel:async()=>{}}};
};
process.on('exit',()=>{if(mode==='good'&&!seen.includes('/'))process.exitCode=2;});
"""

    def run_node(self, mode):
        env = {"PATH": os.defpath, "SYNTHETIC_CASE": mode, "DATABASE_URL": "postgresql://opsolid_runtime_test:synthetic@127.0.0.1:5432/proof"}
        return subprocess.run([shutil.which("node"), "-"], input=(self.PRELUDE + cutover.READ_PROOF).encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, timeout=10)

    def test_marketing_page_must_be_html_200_for_the_read_proof_to_pass(self):
        good = self.run_node("good")
        self.assertEqual((good.returncode, good.stdout), (0, b"read_only_app_proof_ok"))
        for mode in ("page_500", "page_redirect", "page_json"):
            with self.subTest(mode=mode):
                bad = self.run_node(mode)
                self.assertEqual(bad.returncode, 1)
                self.assertEqual(bad.stdout, b"")


if __name__ == "__main__":
    unittest.main()
