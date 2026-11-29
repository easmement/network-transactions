package com.jvodev.networktransactions.web;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

import com.jayway.jsonpath.JsonPath;
import com.jvodev.networktransactions.IntegrationTestBase;

class DnsClientControllerTest extends IntegrationTestBase {

    private static final String NEW_CLIENT = """
            {"hostname":"WS-Test-001.lab.orbitalforge.example","ipAddress":"10.99.0.1",
             "department":"QA","location":"Lab"}""";

    private long create(String json) throws Exception {
        MvcResult res = mvc.perform(post("/api/clients").contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isCreated())
                .andReturn();
        return idOf(res);
    }

    private static long idOf(MvcResult res) throws Exception {
        return ((Number) JsonPath.read(res.getResponse().getContentAsString(), "$.id")).longValue();
    }

    @Test
    void listsClientsSortedByHostname() throws Exception {
        mvc.perform(get("/api/clients"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(SEEDED_CLIENTS)))
                .andExpect(jsonPath("$[0].hostname").value("cam-jade-07.security.orbitalforge.example"));
    }

    @Test
    void getsOneClient() throws Exception {
        mvc.perform(get("/api/clients/1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(1))
                .andExpect(jsonPath("$.hostname").value("ws-atlas-014.hq.orbitalforge.example"))
                .andExpect(jsonPath("$.createdAt", notNullValue()));
    }

    @Test
    void returns404ForUnknownClient() throws Exception {
        mvc.perform(get("/api/clients/9999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("DNS client 9999 not found"));
    }

    @Test
    void createsClientWithLowercasedHostnameAndActiveByDefault() throws Exception {
        mvc.perform(post("/api/clients").contentType(MediaType.APPLICATION_JSON).content(NEW_CLIENT))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id", notNullValue()))
                .andExpect(jsonPath("$.hostname").value("ws-test-001.lab.orbitalforge.example"))
                .andExpect(jsonPath("$.active").value(true))
                .andExpect(jsonPath("$.createdAt", notNullValue()));
    }

    @Test
    void createsInactiveClientWhenActiveIsFalse() throws Exception {
        mvc.perform(post("/api/clients").contentType(MediaType.APPLICATION_JSON).content("""
                        {"hostname":"off.lab.orbitalforge.example","ipAddress":"10.99.0.2","active":false}"""))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.active").value(false));
    }

    @Test
    void rejectsDuplicateHostnameOnCreate() throws Exception {
        mvc.perform(post("/api/clients").contentType(MediaType.APPLICATION_JSON).content("""
                        {"hostname":"WS-ATLAS-014.hq.orbitalforge.example","ipAddress":"10.99.0.3"}"""))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value(
                        "Hostname already exists: WS-ATLAS-014.hq.orbitalforge.example"));
    }

    @Test
    void rejectsInvalidClient() throws Exception {
        mvc.perform(post("/api/clients").contentType(MediaType.APPLICATION_JSON).content("""
                        {"hostname":"not a hostname!","ipAddress":""}"""))
                .andExpect(status().isBadRequest());
    }

    @Test
    void updatesClient() throws Exception {
        long id = create(NEW_CLIENT);
        mvc.perform(put("/api/clients/" + id).contentType(MediaType.APPLICATION_JSON).content("""
                        {"hostname":"ws-test-001.lab.orbitalforge.example","ipAddress":"10.99.0.9",
                         "department":"Platform","location":"DC 9","active":true}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ipAddress").value("10.99.0.9"))
                .andExpect(jsonPath("$.department").value("Platform"))
                .andExpect(jsonPath("$.location").value("DC 9"));
    }

    @Test
    void rejectsUpdateToAnotherClientsHostname() throws Exception {
        long id = create(NEW_CLIENT);
        mvc.perform(put("/api/clients/" + id).contentType(MediaType.APPLICATION_JSON).content("""
                        {"hostname":"ws-atlas-014.hq.orbitalforge.example","ipAddress":"10.99.0.1"}"""))
                .andExpect(status().isConflict());
    }

    @Test
    void returns404WhenUpdatingUnknownClient() throws Exception {
        mvc.perform(put("/api/clients/9999").contentType(MediaType.APPLICATION_JSON).content(NEW_CLIENT))
                .andExpect(status().isNotFound());
    }

    @Test
    void deletesClientTogetherWithItsTransactions() throws Exception {
        long id = create(NEW_CLIENT);
        MvcResult tx = mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content("""
                        {"clientId":%d,"protocol":"DNS","destinationHost":"ns1.resolvr.example",
                         "destinationPort":53,"bytesSent":60,"bytesReceived":200,"latencyMs":9,
                         "status":"SUCCESS"}""".formatted(id)))
                .andExpect(status().isCreated())
                .andReturn();
        long txId = idOf(tx);

        mvc.perform(delete("/api/clients/" + id)).andExpect(status().isNoContent());
        mvc.perform(get("/api/clients/" + id)).andExpect(status().isNotFound());
        mvc.perform(get("/api/transactions/" + txId)).andExpect(status().isNotFound());
    }

    @Test
    void returns404WhenDeletingUnknownClient() throws Exception {
        mvc.perform(delete("/api/clients/9999")).andExpect(status().isNotFound());
    }
}
