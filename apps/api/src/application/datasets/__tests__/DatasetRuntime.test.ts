import { describe, expect, it } from "vitest";
import type { ProjectAsset } from "../../../domain/entities/ProjectAsset";
import type { IFileStorage } from "../../../infra/storage/IFileStorage";
import { normalizeDatasetBuffer } from "../DatasetRuntime";

describe("DatasetRuntime", () => {
    it("normalizes CSV and computes deterministic numeric profiles", async () => {
        const csv = [
            "plant,shift,output_kwh",
            "A,morning,120.5",
            "A,night,132.0",
            "B,morning,98.5",
        ].join("\n");

        const dataset = await normalizeDatasetBuffer(Buffer.from(csv, "utf8"), "text/csv");
        expect(dataset).not.toBeNull();
        expect(dataset!.facts.rowCount).toBe(3);
        expect(dataset!.tables[0]!.profile.columns.find((column) => column.key === "output_kwh")?.valueType).toBe("number");
        expect(dataset!.tables[0]!.profile.columns.find((column) => column.key === "output_kwh")?.sum).toBe(351);
    });

    it("normalizes JSON array-of-records into a table", async () => {
        const json = JSON.stringify([
            { machine: "M1", status: "ok", units: 10 },
            { machine: "M2", status: "ok", units: 15 },
            { machine: "M1", status: "stop", units: 5 },
        ]);

        const dataset = await normalizeDatasetBuffer(Buffer.from(json, "utf8"), "application/json");
        expect(dataset).not.toBeNull();
        expect(dataset!.tables[0]!.name).toBe("root");

        expect(dataset!.tables[0]!.rows.map((row) => row.machine)).toEqual(["M1", "M2", "M1"]);
    });

    it("flattens nested JSON objects into deterministic dotted columns", async () => {
        const json = JSON.stringify([
            {
                machine: "M1",
                telemetry: {
                    output: { kwh: 12.5, unit: "kwh" },
                    status: "ok",
                },
                alarms: ["A1", "A2"],
            },
        ]);

        const dataset = await normalizeDatasetBuffer(Buffer.from(json, "utf8"), "application/json");
        expect(dataset).not.toBeNull();
        expect(dataset!.tables[0]!.profile.columns.some((column) => column.key === "telemetry.output.kwh")).toBe(true);
        expect(dataset!.tables[0]!.rows[0]!["telemetry.output.kwh"]).toBe(12.5);
        expect(dataset!.tables[0]!.rows[0]!.alarms).toBe(2);
        expect(dataset!.limitations.some((entry) => entry.includes("Nested arrays"))).toBe(true);
    });

    it("normalizes repeated XML sibling nodes as a grounded table", async () => {
        const xml = [
            "<plants>",
            '  <plant id="A1"><name>Line A</name><output><kwh>120.5</kwh></output><status>ok</status></plant>',
            '  <plant id="B1"><name>Line B</name><output><kwh>98.2</kwh></output><status>stop</status></plant>',
            "</plants>",
        ].join("");

        const dataset = await normalizeDatasetBuffer(Buffer.from(xml, "utf8"), "application/xml");
        expect(dataset).not.toBeNull();
        expect(dataset!.sourceFormat).toBe("xml");
        expect(dataset!.tables[0]!.name).toBe("plant");
        expect(dataset!.tables[0]!.profile.rowCount).toBe(2);
        expect(dataset!.tables[0]!.profile.columns.some((column) => column.key === "@id")).toBe(true);
        expect(dataset!.tables[0]!.profile.columns.some((column) => column.key === "output.kwh")).toBe(true);
    });

    it("normalizes SQL INSERT dumps into grounded tables", async () => {
        const sql = [
            "INSERT INTO plants (plant_id, shift, output_kwh) VALUES",
            "(1, 'morning', 120.5),",
            "(2, 'night', 98.2);",
            "INSERT INTO alarms (alarm_id, severity) VALUES",
            "(10, 'high'),",
            "(11, 'low');",
        ].join("\n");

        const dataset = await normalizeDatasetBuffer(Buffer.from(sql, "utf8"), "application/sql");
        expect(dataset).not.toBeNull();
        expect(dataset!.sourceFormat).toBe("sql");
        expect(dataset!.tables.find((table) => table.name === "plants")?.profile.rowCount).toBe(2);
        expect(dataset!.tables.find((table) => table.name === "plants")?.rows[0]?.output_kwh).toBe(120.5);
        expect(dataset!.tables.find((table) => table.name === "alarms")?.rows[1]?.severity).toBe("low");
        expect(dataset!.limitations.some((entry) => entry.includes("INSERT INTO"))).toBe(true);
    });

    it("rejects SQL dumps without supported INSERT statements", async () => {
        const sql = "CREATE TABLE plants (plant_id INT, output_kwh FLOAT);";
        await expect(normalizeDatasetBuffer(Buffer.from(sql, "utf8"), "text/sql")).rejects.toThrow(
            "SQL dataset must contain INSERT INTO",
        );
    });

    it("wraps non-tabular XML as a single flattened row with an explicit limitation", async () => {
        const xml = [
            "<machine>",
            "  <name>Press 01</name>",
            "  <telemetry><temperature>72</temperature><pressure>3.4</pressure></telemetry>",
            "</machine>",
        ].join("");

        const dataset = await normalizeDatasetBuffer(Buffer.from(xml, "utf8"), "text/xml");
        expect(dataset).not.toBeNull();
        expect(dataset!.tables[0]!.profile.rowCount).toBe(1);
        expect(dataset!.tables[0]!.rows[0]!["machine.telemetry.temperature"]).toBe("72");
        expect(dataset!.tables[0]!.profile.notes?.[0]).toContain("single-row flattened structure");
    });

});
