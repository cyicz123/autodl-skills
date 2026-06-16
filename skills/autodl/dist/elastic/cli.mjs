import path from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError } from "../core/errors.mjs";
import { getFlagValue, getNumberFlag, hasFlag, printErrorAndExit, printJson, readJsonFile, requireValue } from "../core/cli.mjs";
import { loadRuntimeContext as loadCoreRuntimeContext } from "../core/token.mjs";
import { addBlacklist, deleteDeployment, fetchAllImages, fetchGpuStock, listContainers, listDeployments, listEvents, listBlacklists, setReplicas, stopContainer, stopDeployment, } from "./api.mjs";
import { buildDefaultDeployConfig } from "./schema.mjs";
import { queueSubmit } from "./queue.mjs";
export function loadRuntimeContext(options = {}) {
    return loadCoreRuntimeContext({
        skillDir: options.skillDir ?? defaultSkillDir(),
        defaultHost: "https://private.autodl.com",
        hostEnvName: "AUTODL_ELASTIC_HOST",
        tokenEnvName: "AUTODL_ELASTIC_TOKEN",
        env: options.env ?? process.env,
    });
}
function defaultSkillDir() {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
}
const HELP = `AutoDL elastic deployment CLI

Usage:
  node autodl.mjs elastic deploy <image_uuid> [--name <name>] [--dc-list <dc1,dc2>] [--gpu-name <gpu1,gpu2>] [--gpu-num <n>] [--cmd <command>] [--cuda-v-from <n>] [--cuda-v-to <n>] [--cpu-num-from <n>] [--cpu-num-to <n>] [--memory-size-from <n>] [--memory-size-to <n>] [--price-from <n>] [--price-to <n>] [--interval <n>] [--timeout <n>]
  node autodl.mjs elastic queue-submit <config.json> [--interval 30] [--timeout 0]
  node autodl.mjs elastic images [--page-index 1] [--page-size 100]
  node autodl.mjs elastic deployments [--page-index 1] [--page-size 10]
  node autodl.mjs elastic containers --deployment-uuid <uuid> [--page-index 1] [--page-size 10]
  node autodl.mjs elastic events --deployment-uuid <uuid> [--offset N]
  node autodl.mjs elastic stop-container <container_uuid> [--decrease-one-replica-num] [--no-cache]
  node autodl.mjs elastic set-replicas <deployment_uuid> <replica_num>
  node autodl.mjs elastic stop-deployment <deployment_uuid>
  node autodl.mjs elastic delete-deployment <deployment_uuid>
  node autodl.mjs elastic blacklist <container_uuid> [--comment "..."]
  node autodl.mjs elastic list-blacklist
  node autodl.mjs elastic gpu-stock --region <region_sign> [--json <filters.json>]
`;
export async function main(argv = process.argv.slice(2), io = process, fetchImpl) {
    try {
        if (argv.length === 0 || hasFlag(argv, "--help") || hasFlag(argv, "-h")) {
            io.stdout.write(HELP);
            return 0;
        }
        const command = argv[0];
        const context = loadRuntimeContext();
        if (!context.token) {
            throw new ApiError("token_missing", ".env 中未找到 AUTODL_ELASTIC_TOKEN", {}, 1);
        }
        const apiContext = { host: context.host, token: context.token };
        if (fetchImpl) {
            apiContext.fetchImpl = fetchImpl;
        }
        switch (command) {
            case "deploy": {
                const imageUuid = requireValue(argv[1], "image_uuid");
                const overrides = {};
                const name = getFlagValue(argv, "--name");
                if (name !== undefined)
                    overrides.name = name;
                const dcList = getFlagValue(argv, "--dc-list");
                if (dcList !== undefined)
                    overrides.dc_list = dcList.split(",");
                const gpuName = getFlagValue(argv, "--gpu-name");
                if (gpuName !== undefined)
                    overrides.gpu_name_set = gpuName.split(",");
                if (hasFlag(argv, "--gpu-num"))
                    overrides.gpu_num = getNumberFlag(argv, "--gpu-num", 1);
                const cmd = getFlagValue(argv, "--cmd");
                if (cmd !== undefined)
                    overrides.cmd = cmd;
                if (hasFlag(argv, "--cuda-v-from"))
                    overrides.cuda_v_from = getNumberFlag(argv, "--cuda-v-from", 118);
                if (hasFlag(argv, "--cuda-v-to"))
                    overrides.cuda_v_to = getNumberFlag(argv, "--cuda-v-to", 999);
                if (hasFlag(argv, "--cpu-num-from"))
                    overrides.cpu_num_from = getNumberFlag(argv, "--cpu-num-from", 1);
                if (hasFlag(argv, "--cpu-num-to"))
                    overrides.cpu_num_to = getNumberFlag(argv, "--cpu-num-to", 999);
                if (hasFlag(argv, "--memory-size-from"))
                    overrides.memory_size_from = getNumberFlag(argv, "--memory-size-from", 1);
                if (hasFlag(argv, "--memory-size-to"))
                    overrides.memory_size_to = getNumberFlag(argv, "--memory-size-to", 999);
                if (hasFlag(argv, "--price-from"))
                    overrides.price_from = getNumberFlag(argv, "--price-from", 100);
                if (hasFlag(argv, "--price-to"))
                    overrides.price_to = getNumberFlag(argv, "--price-to", 9000);
                const config = buildDefaultDeployConfig(imageUuid, overrides);
                printJson(await queueSubmit(config, {
                    ...apiContext,
                    intervalSeconds: getNumberFlag(argv, "--interval", 30),
                    timeoutSeconds: getNumberFlag(argv, "--timeout", 0),
                }), io);
                return 0;
            }
            case "queue-submit": {
                const configPath = requireValue(argv[1], "config.json");
                const config = await readJsonFile(configPath);
                printJson(await queueSubmit(config, {
                    ...apiContext,
                    intervalSeconds: getNumberFlag(argv, "--interval", 30),
                    timeoutSeconds: getNumberFlag(argv, "--timeout", 0),
                }), io);
                return 0;
            }
            case "images":
                printJson(await fetchAllImages(apiContext, getNumberFlag(argv, "--page-size", 100)), io);
                return 0;
            case "deployments":
                printJson(await listDeployments(apiContext, getNumberFlag(argv, "--page-index", 1), getNumberFlag(argv, "--page-size", 10)), io);
                return 0;
            case "containers":
                printJson(await listContainers(apiContext, {
                    deployment_uuid: requireValue(getFlagValue(argv, "--deployment-uuid"), "--deployment-uuid"),
                    page_index: getNumberFlag(argv, "--page-index", 1),
                    page_size: getNumberFlag(argv, "--page-size", 10),
                }), io);
                return 0;
            case "events":
                printJson(await listEvents(apiContext, {
                    deployment_uuid: requireValue(getFlagValue(argv, "--deployment-uuid"), "--deployment-uuid"),
                    page_index: 1,
                    page_size: 100,
                    ...(getFlagValue(argv, "--offset") ? { offset: getNumberFlag(argv, "--offset", 0) } : {}),
                }), io);
                return 0;
            case "stop-container":
                printJson(await stopContainer(apiContext, {
                    deployment_container_uuid: requireValue(argv[1], "container_uuid"),
                    decrease_one_replica_num: hasFlag(argv, "--decrease-one-replica-num"),
                    cache_container: !hasFlag(argv, "--no-cache"),
                }), io);
                return 0;
            case "set-replicas":
                printJson(await setReplicas(apiContext, requireValue(argv[1], "deployment_uuid"), Number(requireValue(argv[2], "replica_num"))), io);
                return 0;
            case "stop-deployment":
                printJson(await stopDeployment(apiContext, requireValue(argv[1], "deployment_uuid")), io);
                return 0;
            case "delete-deployment":
                printJson(await deleteDeployment(apiContext, requireValue(argv[1], "deployment_uuid")), io);
                return 0;
            case "blacklist":
                printJson(await addBlacklist(apiContext, requireValue(argv[1], "container_uuid"), getFlagValue(argv, "--comment")), io);
                return 0;
            case "list-blacklist":
                printJson(await listBlacklists(apiContext), io);
                return 0;
            case "gpu-stock": {
                const filtersPath = getFlagValue(argv, "--json");
                const filters = filtersPath ? await readJsonFile(filtersPath) : undefined;
                const stockOptions = {};
                const region = getFlagValue(argv, "--region");
                if (region) {
                    stockOptions.region = region;
                }
                if (filters) {
                    stockOptions.filters = filters;
                }
                printJson(await fetchGpuStock(apiContext, stockOptions), io);
                return 0;
            }
            default:
                throw new ApiError("config_error", `Unknown command: ${String(command)}`, {}, 1);
        }
    }
    catch (error) {
        return printErrorAndExit(error, io);
    }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    process.exitCode = await main();
}
